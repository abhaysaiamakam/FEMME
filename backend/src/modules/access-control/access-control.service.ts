
import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  Prisma,
  SharePermissionStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import {
  ACCESS_PURPOSES,
  isAccessPurpose,
} from './constants/access-purposes.js';
import {
  arePermissionScopes,
  isPermissionScope,
  requiredScopesOf,
} from './constants/permission-scopes.js';
import { isDataUsePermitted } from './constants/data-use-policy.js';
import type {
  AuthorizationDecision,
  AuthorizationRequest,
  AuthorizationDenialReason,
  BreakGlassAuthorizationRequest,
  BreakGlassDecision,
  BreakGlassDenialReason,
} from './types/authorization.types.js';

/** Successful accesses on one grant above which it is flagged for review. */
export const BREAK_GLASS_HIGH_VOLUME_THRESHOLD = 100;

@Injectable()
export class AccessControlService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consentService: ConsentService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Must be called inside the same transaction as the protected
   * health-record operation.
   *
   * ownerId must come from a backend-verified resource lookup,
   * never directly from an untrusted client request.
   */
  async authorize(
    tx: Prisma.TransactionClient,
    request: AuthorizationRequest,
  ): Promise<AuthorizationDecision> {
    const {
      actorId,
      ownerId,
      resourceType,
      resourceId,
      action,
      purpose,
    } = request;
    const requiredScopes = requiredScopesOf(request);

    if (
      !actorId ||
      !ownerId ||
      !resourceType ||
      !resourceId ||
      requiredScopes === null ||
      !isAccessPurpose(purpose)
    ) {
      return this.deny(request, 'INVALID_REQUEST');
    }

    const purposePolicy = ACCESS_PURPOSES[purpose];

    // Data-use registry (ADR-050): some categories may be used only for
    // listed purposes, whoever asks (default-deny for processing purposes).
    if (!isDataUsePermitted(requiredScopes, purpose)) {
      return this.deny(request, 'DATA_USE_NOT_PERMITTED');
    }

    // Shared access is read-only until explicit action-level
    // permissions are implemented.
    if (actorId !== ownerId && action !== 'READ') {
      return this.deny(
        request,
        'INSUFFICIENT_ACTION_PERMISSION',
      );
    }

    // Owner access does not require a SharePermission.
    // Processing purposes still require the owner's consent.
    if (actorId === ownerId) {
      if (purposePolicy.requiresOwnerConsent) {
        const consent = await this.consentService.checkConsent(
          ownerId,
          purposePolicy.consentType,
          purposePolicy.consentPurposeKey,
          tx,
        );

        if (!consent.authorized) {
          return this.deny(
            request,
            this.mapConsentFailure(consent.reason),
          );
        }

        return this.grant(tx, request, {
          reason: 'RESOURCE_OWNER',
          consentDecisionId: consent.decisionId,
        });
      }

      return this.grant(tx, request, {
        reason: 'RESOURCE_OWNER',
      });
    }

    // Find permissions for this owner-recipient pair.
    const permissions = await tx.sharePermission.findMany({
      where: {
        ownerId,
        recipientId: actorId,
      },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      include: {
        recipient: { select: { recoveryHoldUntil: true } },
      },
    });

    if (permissions.length === 0) {
      return this.deny(request, 'PERMISSION_NOT_FOUND');
    }

    // IDN-077: after an email-only account recovery the recipient cannot
    // read other people's shared records until the recovery hold ends.
    const holdUntil = permissions[0].recipient?.recoveryHoldUntil;

    if (holdUntil && holdUntil > new Date()) {
      return this.deny(request, 'RECOVERY_HOLD');
    }

    const permission = permissions.find(
      (item) => item.purposeKey === purposePolicy.key,
    );

    if (!permission) {
      return this.deny(request, 'PURPOSE_MISMATCH');
    }

    // Lock the permission row so a concurrent revocation must
    // wait until this protected transaction completes.
    await tx.$queryRaw`
      SELECT "id"
      FROM "SharePermission"
      WHERE "id" = ${permission.id}
      FOR UPDATE
    `;

    // Re-read after acquiring the lock.
    const currentPermission = await tx.sharePermission.findUnique({
      where: { id: permission.id },
    });

    if (!currentPermission) {
      return this.deny(request, 'PERMISSION_NOT_FOUND');
    }

    if (
      currentPermission.status === SharePermissionStatus.REVOKED ||
      currentPermission.revokedAt !== null
    ) {
      return this.deny(request, 'PERMISSION_REVOKED');
    }

    if (currentPermission.status === SharePermissionStatus.SUSPENDED) {
      return this.deny(request, 'PERMISSION_SUSPENDED');
    }

    if (currentPermission.status === SharePermissionStatus.EXPIRED) {
      return this.deny(request, 'PERMISSION_EXPIRED');
    }

    if (currentPermission.status !== SharePermissionStatus.ACTIVE) {
      return this.deny(request, 'PERMISSION_NOT_ACTIVE');
    }

    if (
      currentPermission.grantedAt === null ||
      currentPermission.acceptedAt === null
    ) {
      return this.deny(request, 'PERMISSION_NOT_ACCEPTED');
    }

    const now = new Date();

    if (
      currentPermission.expiresAt !== null &&
      currentPermission.expiresAt <= now
    ) {
      return this.deny(request, 'PERMISSION_EXPIRED');
    }

    if (currentPermission.purposeKey !== purposePolicy.key) {
      return this.deny(request, 'PURPOSE_MISMATCH');
    }

    if (!arePermissionScopes(currentPermission.scopes)) {
      return this.deny(request, 'SCOPE_NOT_GRANTED');
    }

    // Every required scope must be granted (AND, ADR-047).
    const missingScopes = requiredScopes.filter(
      (scope) => !currentPermission.scopes.includes(scope),
    );

    if (missingScopes.length > 0) {
      return this.deny(request, 'SCOPE_NOT_GRANTED', missingScopes);
    }

    // Processing purposes require the owner's current consent.
    // ConsentService coordinates this check with concurrent
    // grant and withdrawal operations through PostgreSQL locking.
    if (purposePolicy.requiresOwnerConsent) {
      const consent = await this.consentService.checkConsent(
        ownerId,
        purposePolicy.consentType,
        purposePolicy.consentPurposeKey,
        tx,
      );

      if (!consent.authorized) {
        return this.deny(
          request,
          this.mapConsentFailure(consent.reason),
        );
      }

      return this.grant(tx, request, {
        reason: 'SHARED_PERMISSION',
        permissionId: currentPermission.id,
        consentDecisionId: consent.decisionId,
      });
    }

    return this.grant(tx, request, {
      reason: 'SHARED_PERMISSION',
      permissionId: currentPermission.id,
    });
  }

  /**
   * Staff access through a break-glass grant (M1.4, ADR-038). Must run in the
   * same transaction as the protected read. Separate from authorize(): the
   * owner/share path never considers staff, and this path never considers
   * shares, consent or patient sessions.
   *
   * The grant row is locked FOR UPDATE, so a concurrent revocation waits for
   * this read and every later read sees it. Only the grantee may use a grant,
   * only for its patient and scopes, read-only, while ACTIVE and unexpired.
   */
  async authorizeBreakGlass(
    tx: Prisma.TransactionClient,
    request: BreakGlassAuthorizationRequest,
  ): Promise<BreakGlassDecision> {
    const { staffId, grantId, ownerId, resourceType, resourceId, action } = request;
    const requiredScopes = requiredScopesOf(request);

    if (!staffId || !grantId || !ownerId || !resourceType || !resourceId || requiredScopes === null) {
      return this.denyBreakGlass(request, 'INVALID_REQUEST');
    }

    if (action !== 'READ') {
      return this.denyBreakGlass(request, 'INSUFFICIENT_ACTION_PERMISSION');
    }

    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "StaffAccessGrant" WHERE "id" = ${grantId} FOR UPDATE
    `;

    if (locked.length === 0) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_GRANT_NOT_FOUND');
    }

    const grant = await tx.staffAccessGrant.findUniqueOrThrow({
      where: { id: grantId },
      include: { requestedBy: { select: { status: true } } },
    });
    const now = new Date();

    if (grant.requestedById !== staffId) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_NOT_GRANTEE');
    }

    if (grant.subjectUserId !== ownerId) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_SUBJECT_MISMATCH', grant);
    }

    if (grant.requestedBy.status !== 'ACTIVE') {
      return this.denyBreakGlass(request, 'STAFF_NOT_ACTIVE', grant);
    }

    if (grant.status === 'REVOKED' || grant.revokedAt !== null) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_REVOKED', grant);
    }

    if (grant.status !== 'ACTIVE' || grant.activatedAt === null || grant.expiresAt === null || grant.activatedAt > now) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_NOT_ACTIVE', grant);
    }

    if (grant.expiresAt <= now) {
      return this.denyBreakGlass(request, 'BREAK_GLASS_EXPIRED', grant);
    }

    // Every required scope must be in the grant (AND, ADR-047).
    const missingScopes = requiredScopes.filter((scope) => !grant.scopes.includes(scope));

    if (missingScopes.length > 0) {
      return this.denyBreakGlass(request, 'SCOPE_NOT_GRANTED', grant, missingScopes);
    }

    const accessCount = grant.accessCount + 1;
    const flags = new Set(grant.suspicionFlags);

    if (accessCount > BREAK_GLASS_HIGH_VOLUME_THRESHOLD) {
      flags.add('HIGH_ACCESS_VOLUME');
    }

    await tx.staffAccessGrant.update({
      where: { id: grant.id },
      data: { accessCount, lastAccessAt: now, suspicionFlags: [...flags] },
    });

    await this.auditService.record(
      {
        subjectId: ownerId,
        staffActorId: staffId,
        action: AuditAction.ACCESS_GRANTED,
        resourceType,
        resourceId,
        metadata: {
          decision: 'GRANTED',
          reason: 'BREAK_GLASS',
          grantId: grant.id,
          grantKind: grant.kind,
          justification: grant.justification,
          subjectUserId: grant.subjectUserId,
          action,
          ...scopeMetadata(request),
        },
      },
      tx,
    );

    return { authorized: true, reason: 'BREAK_GLASS', grantId: grant.id, grantKind: grant.kind };
  }

  /**
   * Break-glass denials are audited on an independent connection, so they
   * survive the protected transaction's rollback; denied attempts are
   * counted from these rows (never by updating the locked grant row).
   */
  private async denyBreakGlass(
    request: BreakGlassAuthorizationRequest,
    reason: BreakGlassDenialReason,
    grant?: { id: string; kind: string; justification: string },
    missingScopes?: readonly string[],
  ): Promise<BreakGlassDecision> {
    const staffExists = request.staffId
      ? (await this.prisma.staffAccount.count({ where: { id: request.staffId } })) > 0
      : false;

    await this.auditService.record({
      subjectId: request.ownerId || null,
      staffActorId: staffExists ? request.staffId : null,
      action: AuditAction.ACCESS_DENIED,
      resourceType: request.resourceType || 'UNKNOWN',
      resourceId: request.resourceId || null,
      metadata: {
        decision: 'DENIED',
        reason,
        breakGlass: true,
        grantId: request.grantId || null,
        ...(grant ? { grantKind: grant.kind, justification: grant.justification } : {}),
        ...(staffExists ? {} : { claimedStaffId: String(request.staffId ?? '').slice(0, 64) }),
        subjectUserId: request.ownerId || null,
        action: request.action,
        ...scopeMetadata(request),
        ...(missingScopes ? { missingScopes: [...missingScopes] } : {}),
      },
    });

    return { authorized: false, reason };
  }

  private mapConsentFailure(
    reason: string,
  ):
    | 'CONSENT_NOT_GRANTED'
    | 'CONSENT_EXPIRED'
    | 'RECONSENT_REQUIRED'
    | 'NO_ACTIVE_POLICY' {
    switch (reason) {
      case 'CONSENT_EXPIRED':
        return 'CONSENT_EXPIRED';

      case 'RECONSENT_REQUIRED':
        return 'RECONSENT_REQUIRED';

      case 'NO_ACTIVE_POLICY':
        return 'NO_ACTIVE_POLICY';

      default:
        return 'CONSENT_NOT_GRANTED';
    }
  }

  private async grant(
    tx: Prisma.TransactionClient,
    request: AuthorizationRequest,
    details: {
      reason: 'RESOURCE_OWNER' | 'SHARED_PERMISSION';
      permissionId?: string;
      consentDecisionId?: string;
    },
  ): Promise<AuthorizationDecision> {
    await this.auditService.record(
      {
        subjectId: request.ownerId || null,
        actorId: request.actorId,
        action: AuditAction.ACCESS_GRANTED,
        resourceType: request.resourceType,
        resourceId: request.resourceId,
        metadata: {
          decision: 'GRANTED',
          reason: details.reason,
          action: request.action,
          purpose: request.purpose,
          ...scopeMetadata(request),
          ...(details.permissionId
            ? { permissionId: details.permissionId }
            : {}),
        },
      },
      tx,
    );

    return {
      authorized: true,
      reason: details.reason,
      ...(details.permissionId
        ? { permissionId: details.permissionId }
        : {}),
      ...(details.consentDecisionId
        ? { consentDecisionId: details.consentDecisionId }
        : {}),
    };
  }

  /**
   * Denial auditing uses an independent Prisma connection.
   * It deliberately does not participate in the protected
   * transaction, so denied attempts survive its rollback.
   */
  private async deny(
    request: AuthorizationRequest,
    reason: AuthorizationDenialReason,
    missingScopes?: readonly string[],
  ): Promise<AuthorizationDecision> {
    const metadata = {
      decision: 'DENIED',
      reason,
      action: request.action || 'UNKNOWN',
      ...(request.purpose
        ? { purpose: request.purpose }
        : {}),
      ...scopeMetadata(request),
      ...(missingScopes ? { missingScopes: [...missingScopes] } : {}),
    };

    // The id of an account that does not exist is not written down (M2.7, D11): after an erasure, late background work
    // and old links still ask about it.
    const gone = request.ownerId && !(await this.prisma.user.count({ where: { id: request.ownerId } })) ? request.ownerId : null;
    const subjectId = gone ? null : request.ownerId || null;
    const resourceId = gone && request.resourceId === gone ? null : request.resourceId || null;
    const actorId = gone && request.actorId === gone ? null : request.actorId || null;

    try {
      await this.auditService.record({
        subjectId,
        actorId,
        action: AuditAction.ACCESS_DENIED,
        resourceType: request.resourceType || 'UNKNOWN',
        resourceId,
        metadata,
      });
    } catch (error) {
      // An actor that is not a patient account (e.g. a staff identity, M1.4)
      // must still be denied and audited, not fail on the actor foreign key.
      const unknownActor =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';

      if (!unknownActor) {
        throw error;
      }

      await this.auditService.record({
        subjectId,
        actorId: null,
        action: AuditAction.ACCESS_DENIED,
        resourceType: request.resourceType || 'UNKNOWN',
        resourceId,
        metadata: { ...metadata, claimedActorId: String(actorId).slice(0, 64) },
      });
    }

    return {
      authorized: false,
      reason,
    };
  }
}

/**
 * Scope fields for audit metadata: `scope` for a single requirement (the
 * established shape), `scopes` for an AND requirement. Only registered
 * scope names are copied, never free text.
 */
function scopeMetadata(request: { requiredScope?: unknown; requiredScopes?: unknown }) {
  if (request.requiredScopes !== undefined) {
    return Array.isArray(request.requiredScopes)
      ? { scopes: request.requiredScopes.filter((scope): scope is string => isPermissionScope(scope)) }
      : {};
  }

  return isPermissionScope(request.requiredScope) ? { scope: request.requiredScope } : {};
}


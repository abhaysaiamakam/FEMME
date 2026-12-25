# Key management for stored documents (SEC-022, ADR-075)

Applies to the master keys that encrypt uploaded documents and data exports. Other secrets (the MFA key, token secrets) are not covered here. **Not yet sufficient for real health data**: see "What is missing".

## The keys
| Key | What it is | Where it lives |
|---|---|---|
| Master key | 32 random bytes, named. Wraps data keys; never encrypts a document itself | `FEMME_STORAGE_MASTER_KEYS` in the application's environment |
| Data key | 32 random bytes, one per file | In that file's header, wrapped by a master key; in memory only while the file is processed |

File format: [M5.1-STAGE-A](M5.1-STAGE-A.md).

## Create
```
openssl rand -base64 32
```
`FEMME_STORAGE_MASTER_KEYS=<name>:<that value>`. Names: up to 32 of `A-Z a-z 0-9 . _ -`; put the year and month in the name (`prod-2027-01`) so its age is visible. With more than one key, `FEMME_STORAGE_ACTIVE_KEY_ID` names the one for new files. Never reuse a name for a different key, and never reuse the MFA key (the application refuses).

## Store and back up
- Keep the value in the deployment's secret store, never in the repository, an image or a log.
- Keep **a second copy somewhere separate** from the files and their backups. Losing every copy loses every file under that key, permanently.
- Backups of files are encrypted and useless without the key: back up both, apart.
- A restored backup needs the key that was current when its files were written: keep retired keys for as long as any backup that used them exists.

## Who may access
Only the people who deploy the application. Anyone who can read the application's environment, or run code on its host, can read every document.

## Rotation
When: at least yearly (a proposed schedule, not yet an approved policy), and at once if a key may have been seen.

The order matters when more than one instance runs: every instance must be able to **read** the new key before any instance **writes** with it.

1. Add the new key to the list; leave `FEMME_STORAGE_ACTIVE_KEY_ID` naming the old one. Restart every instance.
2. Set `FEMME_STORAGE_ACTIVE_KEY_ID` to the new name. Restart every instance.
3. On the host that holds the files, with the same environment: `node dist/cli/storage-admin.js rewrap --confirm-production`. Exit code 0 means nothing failed.
4. `node dist/cli/storage-admin.js status`. The old name must not appear under `encryptedByKey`.
5. Only then remove the old key from the list and restart. Keep a copy for as long as old backups exist.

`rewrap` can be run again at any time; it replaces a file only after reading the new form back, and only while a record still points to it.

**If the old name still appears after step 4:** `leftAlone` counts files no record points to, and exports within five minutes of expiry. Run again after a few minutes; then deal with files that belong to no record, below.

## Files that belong to no record
A crash between storing and recording can leave one. `node dist/cli/storage-admin.js orphans` counts them and changes nothing. `remove-orphans` (in production with `--confirm-production`) deletes those older than a day. It refuses while any legal hold is active, and when the database knows none of the stored files, which means it is the wrong database. **Do not run it just after restoring the database from a backup**: files newer than the backup would look orphaned.

### If a key may be exposed
Rotate as above at once. Re-wrapping protects the files from someone who has only the old key and gets the files **later**. It does not help against someone who already copied files and key, because the data keys themselves do not change. Treat that as a disclosure (incident process, M6.3).

## Files stored before encryption
`node dist/cli/storage-admin.js encrypt-existing` (in production add `--confirm-production`). The application refuses unencrypted files, so run it before they are needed. `mismatched` files differ from the checksum taken at upload: investigate, do not force.

## When something fails
| What is seen | Meaning | Action |
|---|---|---|
| Start fails: `FEMME_STORAGE_...` | Key missing in production, or malformed | Fix the configuration |
| `STORED_FILE_UNKNOWN_KEY` | The file's key is not configured | Restore that key |
| `STORED_FILE_KEY_UNWRAP_FAILED` | Wrong bytes under that name, or the header or file place was changed | Check the key value; else restore the file from backup |
| `STORED_FILE_INTEGRITY_FAILED`, `NOT_ENCRYPTED`, `HEADER_INVALID` | The file is damaged or was altered | Restore from backup; treat unexplained alteration as an incident |

## Also true
- The malware scanner and the intelligence service receive documents unencrypted over the network between them and the application. Keep all three on one host or a private network until transport encryption is in place (SEC-020).
- Deleting a document removes its file. It does not destroy copies in backups; those age out with the backup schedule (M6.2).
- A master key should wrap far fewer than 2^32 files (random 96-bit nonces); yearly rotation keeps well within that.

## What is missing before real data
- A key service (KMS) holding the master key, with a log of every use: today there is **no access audit of the key** (SEC-022 stays open).
- An approved rotation period and named key holders.
- A rehearsed restore of files together with their key (M6.2).
- An external review of the file format (M6.1).

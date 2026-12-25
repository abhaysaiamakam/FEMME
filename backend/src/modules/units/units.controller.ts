import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ConvertUnitDto } from './dto/convert-unit.dto.js';
import { UnitError, convertDecimal, resolveUnit } from './unit-conversion.js';
import { UNITS, UNIT_KINDS, UNIT_REGISTRY_VERSION } from './unit-registry.js';

/**
 * Reference data for clients (M2.3, D4): the unit registry and a pure conversion. Any signed-in user may read it; it
 * contains no health data and nothing here reads or writes a record.
 */
@Controller('health/units')
@UseGuards(JwtAuthGuard)
export class UnitsController {
  @Get()
  list() {
    return {
      registryVersion: UNIT_REGISTRY_VERSION,
      kinds: UNIT_KINDS.map((kind) => ({
        kind,
        units: UNITS.filter((unit) => unit.kind === kind).map((unit) => ({
          code: unit.code,
          display: unit.display,
          spellings: unit.aliases,
          kindScopedSpellings: unit.scopedAliases,
          displayDecimals: unit.displayDecimals,
          source: unit.source,
        })),
      })),
    };
  }

  @Get('convert')
  convert(@Query() query: ConvertUnitDto) {
    const from = resolveUnit(query.from).unit;
    const to = resolveUnit(query.to).unit;

    if (!from || !to) {
      throw new BadRequestException('Both units must be known to the unit registry');
    }

    const places = query.places ?? to.displayDecimals;

    try {
      return {
        registryVersion: UNIT_REGISTRY_VERSION,
        value: query.value,
        from: from.code,
        to: to.code,
        result: convertDecimal(query.value, from.code, to.code, places),
        places,
        rounding: 'HALF_AWAY_FROM_ZERO',
      };
    } catch (error) {
      if (error instanceof UnitError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}

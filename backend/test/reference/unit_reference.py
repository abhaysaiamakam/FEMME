"""An independent reference for the unit registry (M2.3 stage A).

Written without reading the TypeScript registry: every factor below is derived here from the definition it comes from
(the 1959 international yard and pound agreement, the US gallon, the molar mass of glucose, the definition of the Fahrenheit
scale), using only the standard library's exact fractions. It prints a fixture of exact conversions that the backend tests
compare against, digit for digit, and the unit table the backend registry must equal.

    python3 backend/test/reference/unit_reference.py > backend/test/reference/unit-conversions.reference.json
"""

import json
import sys
from fractions import Fraction
from itertools import product

# ---- definitions, written out ------------------------------------------------------------------------------------------
KILO, MILLI, MICRO, CENTI = Fraction(1000), Fraction(1, 1000), Fraction(1, 10**6), Fraction(1, 100)
POUND_IN_KG = Fraction(45359237, 10**8)                 # 1 lb = 0.45359237 kg exactly
INCH_IN_M = Fraction(254, 10) * MILLI                    # 1 in = 25.4 mm exactly
FOOT_IN_M = 12 * INCH_IN_M                               # 1 ft = 12 in
US_GALLON_L = Fraction(3785411784, 10**9)                # 1 US gal = 3.785411784 L exactly
US_FLUID_OUNCE_L = US_GALLON_L / 128                     # 1 US fl oz = 1/128 US gal
GLUCOSE_MOLAR_MASS = Fraction(180156, 1000)              # g/mol
MG_PER_DL_IN_MMOL_PER_L = Fraction(10, 1) / GLUCOSE_MOLAR_MASS     # 1 mg/dL = 10 mg/L; divided by 180.156 mg per mmol = mmol/L

# kind, factor to the base unit of the kind, offset (base = value * factor + offset)
SPEC = {
    "g": ("MASS", Fraction(1), Fraction(0)),
    "kg": ("MASS", KILO, Fraction(0)),
    "mg": ("MASS", MILLI, Fraction(0)),
    "ug": ("MASS", MICRO, Fraction(0)),
    "[lb_av]": ("MASS", POUND_IN_KG * KILO, Fraction(0)),
    "m": ("LENGTH", Fraction(1), Fraction(0)),
    "cm": ("LENGTH", CENTI, Fraction(0)),
    "mm": ("LENGTH", MILLI, Fraction(0)),
    "[in_i]": ("LENGTH", INCH_IN_M, Fraction(0)),
    "[ft_i]": ("LENGTH", FOOT_IN_M, Fraction(0)),
    "Cel": ("TEMPERATURE", Fraction(1), Fraction(0)),
    "[degF]": ("TEMPERATURE", Fraction(5, 9), -Fraction(32) * Fraction(5, 9)),     # C = (F - 32) * 5/9
    "mmol/L": ("GLUCOSE_CONCENTRATION", Fraction(1), Fraction(0)),
    "mg/dL": ("GLUCOSE_CONCENTRATION", MG_PER_DL_IN_MMOL_PER_L, Fraction(0)),
    "s": ("TIME", Fraction(1), Fraction(0)),
    "min": ("TIME", Fraction(60), Fraction(0)),
    "h": ("TIME", Fraction(60 * 60), Fraction(0)),
    "d": ("TIME", Fraction(24 * 60 * 60), Fraction(0)),
    "wk": ("TIME", Fraction(7 * 24 * 60 * 60), Fraction(0)),
    "a": ("TIME", Fraction(36525, 100) * 24 * 60 * 60, Fraction(0)),          # the mean Julian year, 365.25 days
    "L": ("VOLUME", Fraction(1), Fraction(0)),
    "mL": ("VOLUME", MILLI, Fraction(0)),
    "[foz_us]": ("VOLUME", US_FLUID_OUNCE_L, Fraction(0)),
    "1": ("DIMENSIONLESS", Fraction(1), Fraction(0)),
    "%": ("DIMENSIONLESS", CENTI, Fraction(0)),
}

VALUES = [
    "0", "1", "-1", "0.5", "-0.5", "12.34", "36.6", "98.6", "100", "0.0001", "99999.9999", "-40", "-273.15", "37", "1234567890.123456789",
    "0.000000000001", "5.55", "7", "180.156", "1.005",
]


def fraction_text(value: Fraction) -> str:
    return f"{value.numerator}/{value.denominator}"


def rounded(value: Fraction, places: int) -> str:
    """Half away from zero, written independently of the backend (floor of |x| * 10^p + 1/2)."""

    scaled = abs(value) * 10**places
    whole = (scaled + Fraction(1, 2)).__floor__()
    sign = "-" if value < 0 and whole != 0 else ""
    digits = str(whole).rjust(places + 1, "0")
    return sign + (digits if places == 0 else digits[:-places] + "." + digits[-places:])


def convert(value: Fraction, source: str, target: str) -> Fraction:
    _, f1, o1 = SPEC[source]
    _, f2, o2 = SPEC[target]
    return ((value * f1 + o1) - o2) / f2


def build() -> dict:
    cases = []
    for source, target in product(SPEC, SPEC):
        if source == target or SPEC[source][0] != SPEC[target][0]:
            continue
        for text in VALUES:
            result = convert(Fraction(text), source, target)
            cases.append({"from": source, "to": target, "value": text, "exact": fraction_text(result), "places6": rounded(result, 6), "places2": rounded(result, 2)})
    return {
        "description": "Exact unit conversions from an independent reference (backend/test/reference/unit_reference.py); regenerate, never edit.",
        "units": {code: {"kind": kind, "factor": fraction_text(f), "offset": fraction_text(o)} for code, (kind, f, o) in SPEC.items()},
        "cases": cases,
    }


if __name__ == "__main__":
    sys.stdout.write(json.dumps(build(), indent=1, sort_keys=True) + "\n")

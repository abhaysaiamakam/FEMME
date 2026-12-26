"""Writes the sample papers beside this file, for trying FEMME's Documents screen. Every laboratory, doctor, person and value is made up.

From `intelligence/`: `.venv/bin/python ../docs/sample-reports/make.py [truth.json]`. The optional file lists what each paper says, to score the reader.
"""
import io
import json
import random
import sys
from pathlib import Path

import pymupdf
from PIL import Image, ImageEnhance, ImageFilter

HERE = Path(__file__).resolve().parent
INK, SOFT, RULE = (0.13, 0.15, 0.2), (0.4, 0.43, 0.5), (0.78, 0.8, 0.85)
# file: laboratory, its colour, person, age, collected, sample, title, rows of name, value, unit, low, high
LABS = {
    "1-blood-count-asha": ("Metro Pathology Labs", (0.05, 0.36, 0.55), "Asha Menon", 28, "22/12/2026", "EDTA whole blood", "COMPLETE BLOOD COUNT", [
        ("Hemoglobin", "11.6", "g/dL", "12.0", "15.5"), ("Total Leucocyte Count", "7400", "cells/cumm", "4000", "11000"), ("Platelet Count", "265000", "cells/cumm", "150000", "410000"), ("Hematocrit (PCV)", "35.1", "%", "36.0", "46.0"), ("MCV", "82", "fL", "80", "100")]),
    "2-sugar-and-insulin-asha": ("Metro Pathology Labs", (0.05, 0.36, 0.55), "Asha Menon", 28, "22/12/2026", "Serum, fasting", "GLUCOSE AND INSULIN STUDIES", [
        ("Fasting Glucose", "101", "mg/dL", "70", "99"), ("HbA1c", "5.7", "%", "4.0", "5.6"), ("Fasting Insulin", "15.8", "uIU/mL", "2.6", "24.9"), ("Total Cholesterol", "191", "mg/dL", "0", "200")]),
    "3-hormones-asha": ("Lifeline Reference Laboratory", (0.45, 0.16, 0.42), "Asha Menon", 28, "21/12/2026", "Serum, day 3 of cycle", "HORMONE PROFILE", [
        ("LH", "11.8", "mIU/mL", "2.4", "12.6"), ("FSH", "5.6", "mIU/mL", "3.5", "12.5"), ("Prolactin", "13.1", "ng/mL", "4.8", "23.3"), ("AMH", "6.4", "ng/mL", "1.0", "4.5"), ("TSH", "2.3", "uIU/mL", "0.4", "4.0")]),
    "4-thyroid-lakshmi": ("Sunrise Diagnostics", (0.75, 0.35, 0.05), "Lakshmi Rao", 48, "18/12/2026", "Serum", "THYROID PROFILE", [
        ("TSH", "3.4", "uIU/mL", "0.4", "4.0"), ("Free T4", "1.2", "ng/dL", "0.8", "1.8"), ("Free T3", "3.0", "pg/mL", "2.3", "4.2")]),
    "5-pregnancy-blood-test-priya": ("Sunrise Diagnostics", (0.75, 0.35, 0.05), "Priya Nair", 30, "20/12/2026", "Serum", "ANTENATAL PANEL (THIRD TRIMESTER)", [
        ("Hemoglobin", "10.8", "g/dL", "11.0", "14.0"), ("Ferritin", "17", "ng/mL", "15", "150"), ("Vitamin D (25-OH)", "26", "ng/mL", "30", "100"), ("Vitamin B12", "325", "pg/mL", "200", "900"), ("TSH", "2.0", "uIU/mL", "0.4", "4.0")]),
}
PHOTOS = {"1-blood-count-asha": "6-photo-of-blood-count", "5-pregnancy-blood-test-priya": "7-photo-of-pregnancy-report"}


def flag(value, low, high):
    v = float(value)
    return "Low" if v < float(low) else "High" if v > float(high) else ""


def paper(name, colour, line):
    doc = pymupdf.open(); page = doc.new_page(width=595, height=842)
    page.draw_rect((0, 0, 595, 10), color=colour, fill=colour)
    page.insert_text((40, 52), name.upper(), fontsize=17, fontname="hebo", color=colour)
    page.insert_text((40, 68), line, fontsize=8, color=SOFT)
    page.draw_line((40, 80), (555, 80), color=RULE)
    page.insert_text((40, 812), "SAMPLE for software testing. The laboratory, the people and every value are made up.", fontsize=8, color=SOFT)
    return doc, page


def lab(spec):
    name, colour, who, age, day, sample, title, rows = spec
    doc, page = paper(name, colour, "12 Example Road, Sampletown | Phone 0000 000 000 | Open 7 am to 9 pm")
    for y, left, right in ((102, f"Patient Name: {who}", f"Sample Collected: {day}"), (120, f"Age/Sex: {age} Y / F", f"Sample Type: {sample}"), (138, "Referred By: Dr. Sample (made up)", f"Reported: {day}")):
        page.insert_text((40, y), left, fontsize=10, color=INK); page.insert_text((320, y), right, fontsize=10, color=INK)
    page.insert_text((40, 180), title, fontsize=14, fontname="hebo", color=INK)
    page.draw_rect((40, 194, 555, 216), color=RULE, fill=(0.94, 0.95, 0.97))
    for x, head in zip((48, 250, 330, 410, 505), ("Test", "Result", "Unit", "Reference Range", "Flag")):
        page.insert_text((x, 209), head, fontsize=10, fontname="hebo", color=INK)
    y = 236
    for test, value, unit, low, high in rows:
        mark = flag(value, low, high)
        for x, text, font in ((48, test, "helv"), (250, value, "hebo" if mark else "helv"), (330, unit, "helv"), (410, f"{low} - {high}", "helv"), (505, mark, "hebo")):
            page.insert_text((x, y), text, fontsize=10, fontname=font, color=INK)
        page.draw_line((40, y + 9), (555, y + 9), color=RULE); y += 26
    page.insert_text((40, y + 14), "Please discuss the results with your doctor.", fontsize=9, color=SOFT)
    page.insert_text((400, y + 60), "Dr. Example Pathologist", fontsize=10, color=INK); page.insert_text((400, y + 74), "Consultant pathologist (made up)", fontsize=8, color=SOFT)
    page.insert_text((235, y + 110), "*** End of Report ***", fontsize=9, color=SOFT)
    return doc.tobytes()


def words(name, colour, line, title, lines):
    doc, page = paper(name, colour, line)
    page.insert_text((40, 112), title, fontsize=14, fontname="hebo", color=INK); y = 142
    for text in lines:
        bold = text.endswith(":"); page.insert_textbox((40, y - 11, 555, y + 60), text, fontsize=11, fontname="hebo" if bold else "helv", color=INK)
        y += 20 + 14 * (len(text) // 96)
    return doc.tobytes()


def photo(pdf, seed, bad=False):
    rng = random.Random(seed); doc = pymupdf.open(stream=pdf, filetype="pdf")
    image = Image.open(io.BytesIO(doc[0].get_pixmap(dpi=60 if bad else 170).tobytes("png"))).convert("RGB")
    sheet = Image.new("RGB", (int(image.width * 1.12), int(image.height * 1.08)), (120, 94, 72)); sheet.paste(image, (int(image.width * .06), int(image.height * .04)))
    sheet = sheet.rotate(6 if bad else rng.uniform(-1.6, 1.6), fillcolor=(120, 94, 72), resample=Image.BICUBIC)
    sheet = ImageEnhance.Contrast(sheet).enhance(0.45 if bad else 0.85).filter(ImageFilter.GaussianBlur(4.5 if bad else 0.8))
    shade = Image.linear_gradient("L").resize(sheet.size).point(lambda v: 205 + v // 6)
    sheet = Image.composite(sheet, Image.new("RGB", sheet.size, (60, 50, 40)), shade)
    out = io.BytesIO(); sheet.save(out, "JPEG", quality=78); return out.getvalue()


def main():
    truth = {}
    for key, spec in LABS.items():
        pdf = lab(spec); (HERE / f"{key}.pdf").write_bytes(pdf); truth[f"{key}.pdf"] = spec[7]
        if key in PHOTOS:
            (HERE / f"{PHOTOS[key]}.jpg").write_bytes(photo(pdf, len(truth))); truth[f"{PHOTOS[key]}.jpg"] = spec[7]
    clinic = ("Sample Women's Clinic", (0.43, 0.07, 0.19), "4 Example Street, Sampletown | Phone 0000 000 000")
    rx = words(*clinic, "PRESCRIPTION", ["Patient: Asha Menon, 28 years    Date: 22/12/2026", "Doctor: Dr. Sample (made up)", "Rx:", "1. Tab. Metformin 500 mg, twice a day after food, 90 days", "2. Tab. Paracetamol 500 mg, when needed for headache", "Advice:", "Come back in three months with the blood test."])
    (HERE / "8-prescription-asha.jpg").write_bytes(photo(rx, 9))
    (HERE / "9-ultrasound-asha.pdf").write_bytes(words("Clearview Imaging", (0.1, 0.4, 0.4), "9 Example Avenue, Sampletown | Phone 0000 000 000", "ULTRASOUND OF THE PELVIS", ["Patient: Asha Menon, 28 years    Date: 15/12/2026", "Findings:", "Uterus normal in size and shape. Both ovaries contain many small follicles.", "No free fluid.", "Impression:", "Appearance of polycystic ovaries. To be read together with her history.", "Dr. Example Radiologist (made up)"]))
    (HERE / "10-hospital-discharge-kavya.pdf").write_bytes(words("Sample General Hospital", (0.15, 0.25, 0.55), "1 Example Square, Sampletown | Phone 0000 000 000", "DISCHARGE SUMMARY", ["Patient: Kavya Pillai, 31 years", "Admitted: 11/11/2026    Discharged: 14/11/2026", "Reason:", "Birth of a baby at 39 weeks.", "Course:", "Mother and baby were well when they went home.", "Follow-up:", "Visit at six weeks after the birth.", "Dr. Example Obstetrician (made up)"]))
    (HERE / "11-too-blurry-to-read.jpg").write_bytes(photo(lab(LABS["1-blood-count-asha"]), 3, bad=True)); truth["11-too-blurry-to-read.jpg"] = []
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(truth, indent=1))


if __name__ == "__main__":
    main()

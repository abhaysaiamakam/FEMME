# Source register: urgent symptoms and emergency help

**Not clinically reviewed. Nothing here is active in FEMME.** Read 2026-12-13. It records what official documents say, for a clinician to check. Summaries are in our words.

"Read" means: **Full** = the document's text was read; **Helper** = a helper model fetched and summarised the page, which must be re-read before wording is drafted from it; **No** = could not be read.

## Sources
| ID | Source | Date on it | Read | Country |
|---|---|---|---|---|
| S1 | [ICMR / MoHFW Standard Treatment Workflow: antenatal management of normal pregnancy](https://www.icmr.gov.in/icmrobject/uploads/STWs/1771568619_ante-natalmanagementofnormalpregnancy-7.pdf) | December 2025 | Full | India |
| S2 | [NHS: pelvic pain](https://www.nhs.uk/symptoms/pelvic-pain/) | reviewed 24 Nov 2025 | Helper | UK |
| S3 | [NHS: heavy periods](https://www.nhs.uk/conditions/heavy-periods/) | reviewed 19 Sep 2024 | Helper | UK |
| S4 | [NHS: postmenopausal bleeding](https://www.nhs.uk/conditions/post-menopausal-bleeding/) | reviewed 24 Sep 2026 | Helper | UK |
| S5 | [NHS: ectopic pregnancy](https://www.nhs.uk/conditions/ectopic-pregnancy/) | reviewed 23 Aug 2022; **past its own review date** | Helper | UK |
| S6 | [NHS: headaches](https://www.nhs.uk/symptoms/headaches/) | reviewed 17 Apr 2024 | Helper | UK |
| S7 | [CDC Hear Her: urgent maternal warning signs](https://www.cdc.gov/hearher/maternal-warning-signs/index.html) | 15 May 2024 | Helper | USA |
| S8 | MHA emergency response (112) | — | No (the site refused the fetch) | India |
| S9 | Tele-MANAS (mental health line) and mohfw.gov.in | — | No (certificate error; refused) | India |

## What they say
| # | Claim | Source | Urgency the source gives | Fits `safety-rule/1`? |
|---|---|---|---|---|
| C1 | In pregnancy, report to a health facility: fever; persistent vomiting; abnormal discharge; breathlessness or palpitations; vaginal bleeding; reduced or absent fetal movement after 28 weeks; leaking fluid; severe headache, blurred vision or convulsion; less urine or burning; itching all over | S1, "Danger signals" | "report to health facility"; no timing given | Partly: headache and bleeding only; several signs have no term to record |
| C2 | BP above 140/90 mmHg on two occasions 6 hours apart marks a high-risk pregnancy | S1, "High risk pregnancy" | Delivery and preferably antenatal care at a district hospital or college; **not an emergency instruction** | No: needs two readings over time |
| C3 | Pelvic pain that is severe or worsening, or with fainting, shoulder-tip pain, breathing difficulty, heavy vaginal bleeding or confusion | S2 | Emergency | Partly: severity yes; the accompanying signs no |
| C4 | Pelvic pain while pregnant or possibly pregnant | S2 | Same day | Yes |
| C5 | Very heavy periods (for example changing protection every 1 to 2 hours, over 7 days, large clots) | S3 | GP appointment; the page lists **no** emergency tier | No: protection changes, clots and duration are not recorded |
| C6 | Any bleeding after menopause | S4 | GP; specialist within 2 weeks | No: menopause is not an input |
| C7 | Sudden sharp abdominal pain with fainting, sickness or pallor | S5 | Emergency | No: combination of signs |
| C8 | Headache that is sudden and extremely painful, after a head injury, or with seizure, weakness, vision loss, confusion, stiff neck | S6 | Emergency | Partly: severity only; the accompanying signs no |
| C9 | In pregnancy and up to a year after: a headache that will not go away, fainting, vision changes, fever 38 °C or more, chest pain, trouble breathing, severe belly pain, reduced fetal movement, bleeding more than spotting; after birth a pad or more soaked an hour or clots larger than an egg; thoughts of self-harm | S7 | "Seek medical care immediately" | Partly; "after birth" is not an input |

## Where sources disagree or fall short
- **Headache in pregnancy:** S1 gives no timing; S7 says immediately. The clinician chooses.
- **Heavy bleeding:** S3 has no emergency level while S2 and S7 treat heavy bleeding with other signs as urgent.
- **No official Indian source yet** for headache, pelvic pain or bleeding outside pregnancy.
- **Emergency numbers:** 112 and 14416 appear in search results but were **not confirmed** on an official page. Check them in a browser before listing.
- **Not yet searched:** after birth (Indian source), crisis and self-harm guidance, blood glucose, blood pressure outside pregnancy, and every non-urgent area of FEMME.

## What the format cannot express (for the clinician and for a later version)
Several signs together; a sign that has no symptom term (fainting, convulsion, fetal movement, vision change, fever); two readings over time; weeks of pregnancy; after birth; after menopause; duration; amount of bleeding.

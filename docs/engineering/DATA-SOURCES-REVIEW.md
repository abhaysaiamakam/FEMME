# Real-world datasets for FEMME: what exists and what may be used

Researched 2026-12-13 from public pages. **Nothing was downloaded, registered for or signed. This is not legal advice**, and not a search of the whole web. **R** = the source page was read; **S** = seen only in a search summary; **N** = could not be read.

## Conclusion
No dataset found may simply replace synthetic data for FEMME's development. The useful ones are limited to research, non-commercial use or named institutions. A few can help **check the analysis methods**, if someone eligible applies for them. The project rule (synthetic data only, R-08) is unchanged and would need the owner's decision.

## The sources asked about
| Source | What it is | Access and limits | For a product company | Level |
|---|---|---|---|---|
| [mcPHASES](https://physionet.org/content/mcphases/) | 42 young adults in Canada: daily symptoms, hormones, wearables, glucose | Credentialed account, a training course, signed agreement. Lawful **scientific research only**; no sharing of access | Product use is not mentioned; outside "research" on a plain reading. Ask | R |
| [KI EndoLIST](https://physionet.org/content/ki-endolist/1.0.0/) | 34 endometriosis patients in Israel: daily symptom files, median 134 days | Registered account, signed agreement; same research-only wording | Same. Ask | R |
| [Zutsu Note](https://zutsu-note.com/en-us/for-researcher) | Japanese headache diary; about 4,400 consented users: headache, medicines, sleep, menstruation, weather | Medical or research institution with ethics approval; **no company involved** (company studies are paid, by discussion); not to be put into AI tools that train on inputs. Its privacy page mentions commercial sharing, which conflicts | Not on the academic terms. Contact them | R |
| [SWAN](https://www.icpsr.umich.edu/web/ICPSR/studies/28762) | US midlife study, 3,302 women | Public-use files for registered users; ICPSR bars redistribution. Its own terms and daily-diary access **not read** | Unknown | N/S |
| [Clue](https://helloclue.com/landing/scientific-research) | Period-tracking app records | No download. Research partnership and data agreement, on their criteria | Not stated. Ask | R |
| [PCOSGen](https://zenodo.org/records/10430727) | Ultrasound **images**, not people's histories; gathered from YouTube, websites and Kaggle | CC BY 4.0, but no consent or ethics statement | **Do not use**: origin and consent unclear, and FEMME reads no scans for PCOS | R |
| Other PCOS sets ([Kaggle](https://www.kaggle.com/datasets/prasoonkottarathil/polycystic-ovary-syndrome-pcos), figshare) | Tables of clinic measures | Pages did not load; licence unknown | Do not use until the licence and consent are read | N |
| [American Registry for Migraine Research](https://americanmigrainefoundation.org/research/) | US clinic registry | New intake paused in 2020; no data-access terms published | Contact the foundation | R |

## Others found
| Source | Limits | Level |
|---|---|---|
| [Marquette cycle data](https://epublications.marquette.edu/data_nfp/7/) | Cycle charts from a family-planning trial; consented to reuse; **CC BY-NC-ND**: no commercial use, no adapted copies | R |
| [Cyclists' daily data](https://zenodo.org/records/22769178) | CC BY 4.0; very small; consent and size not stated | R |
| [NICHD DASH (BioCycle)](https://dash.nichd.nih.gov/) | Qualified institutions; commercial use prohibited | S |
| NHANES | Statistical reporting and analysis only; not daily diaries | S |
| [All of Us](https://support.researchallofus.org/hc/en-us/articles/22346942074132-Data-Access-Framework) | Commercial development allowed, but records cannot be downloaded from their workbench | S |
| Apple Women's Health Study; UK Biobank | No route found for the first; the second not searched properly | S |

## Law in India (S)
The [data protection rules of 2025](https://iapp.org/news/a/dawn-of-india-s-new-privacy-era) have a research exemption that reportedly does not cover decisions about an individual, with duties starting in May 2027. ICMR ethics rules require consent or an ethics committee's waiver for secondary research use. A lawyer must answer for FEMME (M6.4).

## What real data would be for
| Use | Real data needed? |
|---|---|
| Testing that the software is correct | **No.** Made-up data with hand-counted answers is better: a real dataset has no known right answer |
| Seeing how often women really log, to set the logging and both-halves numbers | Yes, helpful |
| Checking how often a method "finds" something by chance | Yes, helpful |
| Training a predictive model | Yes, with consent for that purpose, then validation |
| Clinical claims | A dataset is not enough: it needs a study and a reviewer |

None found is of women in India.

## Routes
| Route | What it takes |
|---|---|
| A. Partner with a university or clinician who has ethics approval | They apply for mcPHASES, KI EndoLIST or Zutsu Note and run our methods on their side. May also solve the reviewer question (DD-047) |
| B. Ask the data owners for product or validation use | A written request per source |
| C. FEMME's own consented study | Ethics approval, consent wording, security review and legal advice first; the only source that matches FEMME's users |

If anyone obtains restricted files: keep them out of this repository, the development and test databases, and AI services (including Claude) unless the agreement clearly allows it.

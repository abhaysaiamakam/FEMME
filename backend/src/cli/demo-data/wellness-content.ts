/**
 * Wellness content for the demonstration database only (H4 stage B, M17.3): 40 short plain-language items on breathing, meditation, relaxation,
 * sleep, mental wellbeing, eating and movement by cycle phase and life stage. Written from the public pages named in WELLNESS_SOURCES, not copied.
 * **Demonstration content, not clinically reviewed**; approved only by the made-up reviewers of the demonstration.
 *
 * Rules the texts follow (a unit test enforces them): they are supportive and educational, never medical or mental healthcare, and say so; they
 * never say anything is "normal" or safe for her; they set no calorie, weight, portion or macro target and never speak of losing weight (DD-037
 * stays open); they name no medicine or dose; and each ends with when to get help, then the two notices. Mental-wellbeing items say to contact
 * emergency services or a crisis service at once and point to the help listings FEMME shows for her region; no phone number is written here.
 */
export type WellnessSourceKey = 'NHS_BREATHING' | 'NHS_MINDFULNESS' | 'NHS_SLEEP' | 'NHS_EATWELL' | 'NHS_PCOS' | 'NHS_ACTIVITY' | 'NHS_PREGNANCY_EXERCISE' | 'NHS_MENOPAUSE' | 'NHS_MENTAL' | 'WHO_ACTIVITY';

export const WELLNESS_SOURCES: Record<WellnessSourceKey, { type: 'GOVERNMENT_AUTHORITY' | 'MEDICAL_ORGANISATION'; title: string; publisher: string; publicationYear: number; reference: string }> = {
  NHS_BREATHING: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: breathing exercises for stress', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/' },
  NHS_MINDFULNESS: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: mindfulness', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/mental-health/self-help/tips-and-support/mindfulness/' },
  NHS_SLEEP: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: how to fall asleep faster and sleep better', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/every-mind-matters/mental-wellbeing-tips/how-to-fall-asleep-faster-and-sleep-better/' },
  NHS_EATWELL: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: eat well', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/live-well/eat-well/' },
  NHS_PCOS: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: polycystic ovary syndrome', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/conditions/polycystic-ovary-syndrome-pcos/' },
  NHS_ACTIVITY: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: exercise', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/live-well/exercise/' },
  NHS_PREGNANCY_EXERCISE: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: exercise in pregnancy', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/pregnancy/keeping-well/exercise/' },
  NHS_MENOPAUSE: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: menopause', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/conditions/menopause/' },
  NHS_MENTAL: { type: 'GOVERNMENT_AUTHORITY', title: 'NHS: mental health', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/mental-health/' },
  WHO_ACTIVITY: { type: 'MEDICAL_ORGANISATION', title: 'WHO: physical activity', publisher: 'World Health Organization', publicationYear: 2025, reference: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity' },
};

export type WellnessCategory = 'BREATHING' | 'MEDITATION' | 'RELAXATION' | 'SLEEP' | 'MENTAL' | 'CYCLE_NUTRITION' | 'CYCLE_MOVEMENT' | 'PCOS' | 'PREGNANCY_MOVEMENT' | 'POSTPARTUM' | 'PERIMENOPAUSE' | 'EVERYDAY';
export interface WellnessItem { key: string; title: string; body: string; category: WellnessCategory; healthDomain: 'general-womens-health' | 'pcos' | 'pregnancy' | 'postpartum' | 'perimenopause-menopause' | 'pmdd'; specialty: 'general-practice' | 'obstetrics' | 'gynaecology'; sources: WellnessSourceKey[] }

export const WELLNESS_NOTICE = 'This is general wellbeing information. It is not medical or mental healthcare and does not replace it.';
export const DEMO_NOTICE = 'This is demonstration content and has not been clinically reviewed.';
export const CRISIS_LINE = 'If you are thinking about harming yourself, or you cannot keep yourself safe, contact your local emergency number or a crisis service now, or ask someone near you to stay with you. FEMME can show the help listings for your region.';

const CARE: Record<WellnessCategory, string> = {
  BREATHING: 'Stop and breathe as you usually do if you feel dizzy, light-headed, or more anxious. Speak to your doctor if breathlessness, chest pain or faintness happens, and contact emergency services at once if it is severe.',
  MEDITATION: 'Stop if it brings up distress that you cannot settle. Speak to your doctor or a mental health professional if low mood, worry or distressing memories last or get in the way of your day.',
  RELAXATION: 'Stop if anything hurts, or if you feel dizzy or unwell. Speak to your doctor if pain, tiredness or tension keep returning or get in the way of your day.',
  SLEEP: 'Speak to your doctor if poor sleep lasts for weeks, if you stop breathing or choke in your sleep, or if tiredness makes daytime tasks unsafe.',
  MENTAL: `Speak to your doctor or a mental health professional if your mood, worry or energy change and stay changed, or get in the way of your day. ${CRISIS_LINE}`,
  CYCLE_NUTRITION: 'Speak to your doctor or a dietitian before changing how you eat if you have a medical condition, are pregnant, take medicines, or have ever had difficulty with food. Contact your doctor if you have very heavy bleeding, severe pain, or sudden tiredness or breathlessness.',
  CYCLE_MOVEMENT: 'Stop and rest if you feel dizzy, unwell or in sharp pain. Speak to your doctor if exercise brings on chest pain, faintness or unusual breathlessness, or if period pain or bleeding stops you doing daily things.',
  PCOS: 'Speak to your doctor or a dietitian before changing how you eat or move if you take medicines, have another condition, or have ever had difficulty with food. Speak to your doctor about periods that stop, very heavy bleeding, or symptoms that worry you.',
  PREGNANCY_MOVEMENT: 'Stop at once and contact your midwife, doctor or maternity unit if you have bleeding, fluid leaking, dizziness or faintness, chest pain, unusual breathlessness before you start, a painful swollen calf, regular painful tightenings, or your baby is moving less than usual. Ask your midwife or doctor before starting or changing any exercise.',
  POSTPARTUM: 'Contact your midwife, doctor or health visitor if you have heavy bleeding, a fever, severe pain, a painful swollen calf, chest pain, breathlessness, or thoughts of harming yourself or your baby. Ask your midwife or doctor before starting or returning to exercise.',
  PERIMENOPAUSE: 'Speak to your doctor if symptoms get in the way of your day, if you have bleeding after a gap of many months or heavy or very frequent bleeding, or if low mood lasts. Contact your doctor at once for chest pain or breathlessness.',
  EVERYDAY: 'Speak to your doctor if you have a medical condition that affects what you should drink or eat, or if tiredness, thirst or changes in your body worry you.',
};

const make = (category: WellnessCategory, key: string, title: string, healthDomain: WellnessItem['healthDomain'], sources: WellnessSourceKey[], text: string, specialty: WellnessItem['specialty'] = 'general-practice'): WellnessItem =>
  ({ key: `wellness-${key}`, title, category, healthDomain, specialty, sources, body: `${text} ${CARE[category]} ${WELLNESS_NOTICE} ${DEMO_NOTICE}` });

const G = 'general-womens-health' as const;
const B = ['NHS_BREATHING'] as WellnessSourceKey[];
const M = ['NHS_MINDFULNESS'] as WellnessSourceKey[];

export const WELLNESS_CONTENT: readonly WellnessItem[] = [
  // breathing (4)
  make('BREATHING', 'breathing-slow', 'A slow breathing minute', G, B, 'Sit or lie comfortably. Breathe in through your nose for a count of about four, and out through your mouth for a count of about six. Let your shoulders drop. Many women find a few minutes of slower breathing helps them feel calmer. Stay with it for as long as it feels comfortable.'),
  make('BREATHING', 'breathing-belly', 'Belly breathing', G, B, 'Rest one hand on your tummy. As you breathe in, let your hand rise a little; as you breathe out, let it fall. Keep the breath gentle and unforced. This can help you notice tension you were holding. Try it sitting, lying down, or while you wait.'),
  make('BREATHING', 'breathing-box', 'Square breathing', G, B, 'Imagine the four sides of a square. Breathe in for a count of four, hold gently for four, breathe out for four and rest for four. If holding is uncomfortable, skip the holds and just breathe in and out slowly.'),
  make('BREATHING', 'breathing-sigh', 'A long sigh out', G, B, 'Breathe in through your nose, then take a second short sip of air, and let a long, slow breath out through your mouth. Repeat a few times. Some people use it for a quick reset between tasks.'),
  // meditation (4)
  make('MEDITATION', 'meditation-body-scan', 'A body scan', G, M, 'Lie down or sit. Bring your attention slowly from your feet up to your head, noticing each part without trying to change it. If your mind wanders, bring it back kindly. You can pause at any point.'),
  make('MEDITATION', 'meditation-mindful-minute', 'A mindful minute', G, M, 'Pause and notice five things you can see, four you can feel, three you can hear, two you can smell and one you can taste. It brings your attention to the present without needing any special place.'),
  make('MEDITATION', 'meditation-kind-thoughts', 'Kind thoughts for yourself', G, M, 'Sit quietly and think of something kind you would say to a friend in your place. Say it to yourself, slowly. Notice how it feels, and let it be whatever it is.'),
  make('MEDITATION', 'meditation-wind-down', 'A wind-down meditation for evening', G, M, 'In dim light, breathe slowly and let each breath out lengthen a little. Let thoughts of the day pass like clouds, without following them. Finish by noticing the weight of your body on the bed or chair.'),
  // relaxation (4)
  make('RELAXATION', 'relaxation-muscles', 'Tense and release', G, ['NHS_MENTAL'], 'Working from your feet to your face, tighten one group of muscles gently for a few seconds, then let go and notice the difference. Skip any part that is sore or injured.'),
  make('RELAXATION', 'relaxation-warmth', 'Warmth and rest', G, ['NHS_MENTAL'], 'A warm bath, a warm drink or a warm wrap can help you settle. Some women find warmth on the lower tummy eases period aches. Keep anything warm comfortable against your skin, and do not fall asleep on it.', 'gynaecology'),
  make('RELAXATION', 'relaxation-stretch', 'Gentle evening stretches', G, ['NHS_ACTIVITY'], 'Slow stretches for the neck, shoulders, back and hips, held as long as feels comfortable and never into pain, can help you unwind before bed. Breathe slowly as you stretch.'),
  make('RELAXATION', 'relaxation-grounding', 'Grounding through your senses', G, M, 'Press your feet into the floor, feel the chair under you, and name a few things you can see around you. It can help when thoughts are racing. Come back to it as often as you like.'),
  // sleep (3)
  make('SLEEP', 'sleep-routine', 'A steady sleep routine', G, ['NHS_SLEEP'], 'Going to bed and getting up at similar times, keeping your room cool, dark and quiet, and using the bed for sleep can all help. Your own cycle, stage of life and circumstances may change how you sleep, and that is worth noting in your record.'),
  make('SLEEP', 'sleep-evening', 'Evenings that help sleep', G, ['NHS_SLEEP'], 'Many people sleep better with less caffeine later in the day, a lighter evening meal, and quieter, dimmer evening hours. Try changing one thing at a time and see what you notice.'),
  make('SLEEP', 'sleep-screens', 'Screens and sleep', G, ['NHS_SLEEP'], 'Bright screens and active feeds close to bedtime can keep your mind busy. Some women put the phone away for a while before bed and keep a notebook for thoughts that would otherwise keep them awake.'),
  // mental wellbeing (6)
  make('MENTAL', 'mental-low-mood', 'When your mood is low', G, ['NHS_MENTAL'], 'Low mood happens to many women at different times, and it is not a failing. Small steps such as going outside, eating regular meals, moving a little, and speaking to someone you trust can help. Recording your mood in FEMME can also help you and your doctor see how it changes over time.'),
  make('MENTAL', 'mental-mood-and-cycle', 'Mood and your cycle', 'pmdd', ['NHS_MENTAL'], 'Some women notice that mood, irritability or anxiety change at particular points in their cycle. Recording your mood each day alongside your cycle can show whether this happens for you, and gives your doctor something clear to look at. A pattern in your records does not tell you what is causing it.', 'gynaecology'),
  make('MENTAL', 'mental-worry', 'When worry will not stop', G, ['NHS_MENTAL'], 'Write down what you are worried about, then separate what you can do something about from what you cannot. Slow breathing and grounding can help in the moment. Talking to someone, a friend, your doctor or a counsellor, often helps more than carrying it alone.'),
  make('MENTAL', 'mental-journal', 'Writing it down', G, ['NHS_MENTAL'], 'A few lines about your day, what went well, and what was hard can help you see your own patterns. It is private to you. You decide whether anything in it is ever shared.'),
  make('MENTAL', 'mental-stress-check', 'A stress check-in', G, ['NHS_MENTAL'], 'Ask yourself: how is my body, how is my mind, what do I need today? Small answers count. Tracking this a few times a week can help you notice when stress is building.'),
  make('MENTAL', 'mental-urgent-help', 'Getting help now', G, ['NHS_MENTAL'], 'Some feelings are too big to manage alone, and asking for help is a strong thing to do. You can tell a friend or family member, your doctor, or a crisis service, and you can do it today.'),
  // cycle-aware nutrition (4) and movement (4)
  make('CYCLE_NUTRITION', 'nutrition-phase-menstrual', 'Eating around your period', G, ['NHS_EATWELL'], 'Some women feel tired during their period and like regular meals with iron-containing foods such as beans, lentils, leafy greens, and meat or fish if they eat it, with vitamin C foods alongside. Drinking enough fluid and eating regularly can help with energy. These are common reports, not rules, and your cycle phase here is an estimate from your own records.', 'gynaecology'),
  make('CYCLE_NUTRITION', 'nutrition-phase-follicular', 'Eating in the first half of your cycle', G, ['NHS_EATWELL'], 'Many women feel their energy rising after their period. A mix of fruit, vegetables, wholegrains, beans, and dairy or alternatives gives you plenty to choose from. Eat in a way that suits you, your culture and your budget. Your cycle phase here is an estimate from your own records.'),
  make('CYCLE_NUTRITION', 'nutrition-phase-ovulation', 'Eating around ovulation', G, ['NHS_EATWELL'], 'Some women notice changes in appetite and energy around the middle of the cycle. Regular meals, plenty of fluid, and foods you enjoy are a good place to begin. Your cycle phase here is an estimate from your own records, and it is not a measurement.'),
  make('CYCLE_NUTRITION', 'nutrition-phase-luteal', 'Eating in the week before your period', G, ['NHS_EATWELL'], 'Some women notice stronger cravings, bloating or tiredness before their period. Regular meals with wholegrains and beans, and plenty of fluid, help some women feel steadier. Noticing a craving is not a fault. Your cycle phase here is an estimate from your own records.', 'gynaecology'),
  make('CYCLE_MOVEMENT', 'movement-phase-menstrual', 'Moving during your period', G, ['NHS_ACTIVITY'], 'Gentle movement such as walking, stretching or yoga helps some women with period aches and mood, and rest is just as valid. Listen to how you feel today. Your cycle phase here is an estimate from your own records.', 'gynaecology'),
  make('CYCLE_MOVEMENT', 'movement-phase-follicular', 'Moving in the first half of your cycle', G, ['NHS_ACTIVITY'], 'Many women feel more energetic after their period and enjoy trying something new or building up a little. Build up slowly, and keep rest days. Your cycle phase here is an estimate from your own records.'),
  make('CYCLE_MOVEMENT', 'movement-phase-ovulation', 'Moving around ovulation', G, ['NHS_ACTIVITY'], 'Some women feel strong in the middle of their cycle. Warm up well and move in the ways you enjoy. Your cycle phase here is an estimate from your own records, not a measurement.'),
  make('CYCLE_MOVEMENT', 'movement-phase-luteal', 'Moving in the week before your period', G, ['NHS_ACTIVITY'], 'Some women feel more tired or achy before their period, and prefer walking, swimming or stretching to harder exercise. Choose what feels right on the day. Your cycle phase here is an estimate from your own records.', 'gynaecology'),
  // PCOS (3)
  make('PCOS', 'pcos-eating', 'Eating well with PCOS', 'pcos', ['NHS_PCOS', 'NHS_EATWELL'], 'Eating regular meals built around vegetables, wholegrains, beans, and sources of protein helps many women with PCOS feel steadier. There is no single food plan for PCOS, and what suits you depends on you. A dietitian can help you build one that fits your life.', 'gynaecology'),
  make('PCOS', 'pcos-movement', 'Moving with PCOS', 'pcos', ['NHS_PCOS', 'NHS_ACTIVITY'], 'Regular movement you enjoy, whether walking, dancing, swimming or strength work, can help how you feel and sleep. Start where you are and build slowly. How you feel is what counts.', 'gynaecology'),
  make('PCOS', 'pcos-tracking', 'What to record with PCOS', 'pcos', ['NHS_PCOS'], 'Recording your periods, symptoms such as acne or hair changes, sleep, and any test results gives you and your doctor a clear picture over time. A record shows what happened; it does not by itself explain why.', 'gynaecology'),
  // pregnancy movement (3)
  make('PREGNANCY_MOVEMENT', 'pregnancy-movement-general', 'Staying active in pregnancy', 'pregnancy', ['NHS_PREGNANCY_EXERCISE'], 'Many women are able to stay active in pregnancy with walking, swimming or antenatal classes, and it can help sleep and mood. What suits you depends on your pregnancy, and your midwife or doctor can advise you. You should be able to hold a conversation while you move.', 'obstetrics'),
  make('PREGNANCY_MOVEMENT', 'pregnancy-movement-pelvic-floor', 'Pelvic floor exercises', 'pregnancy', ['NHS_PREGNANCY_EXERCISE'], 'The muscles that support your bladder and womb can be exercised by gently squeezing and lifting as if you were stopping the flow of urine, then letting go fully. Breathe as you usually do while you do it. Your midwife or physiotherapist can show you how.', 'obstetrics'),
  make('PREGNANCY_MOVEMENT', 'pregnancy-movement-stop-signs', 'When to stop moving', 'pregnancy', ['NHS_PREGNANCY_EXERCISE'], 'Stop at once if you feel unwell in any way. The signs below matter more than finishing a session, and you should not wait to see whether they pass.', 'obstetrics'),
  // postpartum (2)
  make('POSTPARTUM', 'postpartum-gentle-movement', 'Gentle movement after birth', 'postpartum', ['NHS_ACTIVITY'], 'Many women begin with short walks and gentle pelvic floor exercises in the days after birth, as they feel able. How soon you can do more depends on how you gave birth and how you feel, so ask your midwife or doctor, and go at your own pace.', 'obstetrics'),
  make('POSTPARTUM', 'postpartum-rest-and-mood', 'Rest and mood after birth', 'postpartum', ['NHS_MENTAL'], 'Broken sleep, a new routine and big feelings are common reports after a birth. Rest when you can, accept help, and tell someone how you are really feeling. Low mood, worry, or feeling unable to cope that lasts is something to tell your midwife, doctor or health visitor. ' + CRISIS_LINE, 'obstetrics'),
  // perimenopause (2)
  make('PERIMENOPAUSE', 'perimenopause-hot-flushes', 'Hot flushes and night sweats', 'perimenopause-menopause', ['NHS_MENOPAUSE'], 'Lighter layers, a cooler bedroom, cool drinks, and noticing what brings a flush on can help some women. Recording when they happen helps you and your doctor see any pattern.', 'gynaecology'),
  make('PERIMENOPAUSE', 'perimenopause-movement-and-bones', 'Movement through the change', 'perimenopause-menopause', ['NHS_MENOPAUSE', 'WHO_ACTIVITY'], 'Walking, strength work and balance exercises you enjoy can help how you feel, sleep and stay strong as your body changes. Build up slowly and keep to what feels right for you.', 'gynaecology'),
  // everyday (3)
  make('EVERYDAY', 'everyday-hydration', 'Drinking enough', G, ['NHS_EATWELL'], 'Water, and other drinks you enjoy, through the day help many women with tiredness and headaches. Notice your thirst and your urine colour, and drink more in hot weather or when you are active. You can record your drinks in FEMME.'),
  make('EVERYDAY', 'everyday-consistency', 'Small, steady movement', G, ['NHS_ACTIVITY', 'WHO_ACTIVITY'], 'Short, regular movement you enjoy tends to be easier to keep going than rare big efforts. FEMME can show how many days you were active, without grading you, and a rest day is never a failure.'),
  make('EVERYDAY', 'everyday-routine', 'A routine that fits you', G, ['NHS_EATWELL', 'NHS_ACTIVITY'], 'Pick one small habit that suits your day, such as a walk after a meal or a glass of water with each meal, and see how it feels. Change it whenever it stops helping.'),
];

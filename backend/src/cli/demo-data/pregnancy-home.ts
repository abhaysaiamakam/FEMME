import { careLine, DEMO, EDUCATION_SOURCES, WEEKS, type EducationItem, type EducationSourceKey } from './pregnancy-education.js';

/**
 * What the Pregnancy home screen reads: one item for each week from 5 to 40, food ideas for each stage, and foods to take care with.
 * **Demonstration content, not clinically reviewed**, under the same rules as the education texts. Each line is `Label: text`, so the
 * screen can place it; a reader without the screen still gets plain sentences. Written from the public pages named here, not copied.
 */
export type HomeSourceKey = EducationSourceKey | 'NIN_PREGNANCY';

export const HOME_SOURCES: Record<HomeSourceKey, { type: 'GOVERNMENT_AUTHORITY' | 'MEDICAL_ORGANISATION'; title: string; publisher: string; publicationYear: number; reference: string }> = {
  ...EDUCATION_SOURCES,
  // read on Vikaspedia, the Government of India portal, which credits the National Institute of Nutrition; the original PDF could not be opened
  NIN_PREGNANCY: { type: 'GOVERNMENT_AUTHORITY', title: 'Nutrition for pregnant and lactating women', publisher: 'National Institute of Nutrition, Hyderabad (Vikaspedia)', publicationYear: 2024, reference: 'https://en.vikaspedia.in/viewcontent/health/nutrition/dietary-guidelines-1/nutrition-for-pregnant-and-lactating-women' },
};

export interface HomeItem extends Omit<EducationItem, 'sources'> { sources: HomeSourceKey[] }

/** Lengths and comparisons as the NHS week pages give them; the weeks between use the last one given. */
const SIZES: ReadonlyArray<readonly [number, string, string]> = [[6, '6 mm', 'a pea'], [8, '16 mm', 'a raspberry'], [10, '3 cm', 'an apricot'], [12, '5 cm', 'a plum'], [16, '12 cm', 'an avocado'], [20, '26 cm', 'a banana'], [24, '30 cm', 'a corn cob'], [28, '38 cm', 'a brinjal'], [32, '42 cm', 'a bunch of celery'], [36, '47 cm', 'a tall lettuce'], [40, '51 cm', 'a pumpkin']];

/** One more thing the NHS page of that week names. */
const MORE: Record<number, string> = {
  10: 'The eyes can react to light, and the ears and nostrils are forming.', 12: 'The skeleton is starting to harden into bone.', 16: 'The hands can make little fists.', 20: 'Sucking a thumb helps the baby practise for feeding.',
  28: 'The heartbeat can be heard through a stethoscope.', 36: 'The baby can suck and digest milk.',
};

function sizeLine(week: number): string {
  const size = SIZES.filter(([from]) => from <= week).at(-1);
  return size ? `Size: About ${size[1]} long${size[0] === week ? '' : ` by week ${size[0]}`}, like ${size[2]}.` : 'Size: Smaller than a pea.';
}

const weekItems: HomeItem[] = Array.from({ length: 36 }, (_, i) => i + 5).map((week) => {
  const [what, notice, think] = WEEKS[week];
  return {
    key: `pregnancy-home-week-${String(week).padStart(2, '0')}`, title: `Your baby in week ${week}`, specialty: 'obstetrics', sources: ['NHS_WEEKS', 'NHS_PREGNANCY'],
    body: [sizeLine(week), `Growing: ${[what, MORE[week]].filter(Boolean).join(' ')}`, `Notice: ${notice}`, `Keep in mind: ${think}`, careLine(week), DEMO].join('\n'),
  };
});

const food = (stage: string, title: string, lines: string[], tip: string): HomeItem => ({
  key: `pregnancy-home-food-${stage}`, title, specialty: 'general-practice', sources: ['NIN_PREGNANCY', 'NHS_DIET'],
  body: [...lines, `Tip: ${tip}`, 'If you have diabetes or another condition, the plan from your doctor or dietitian comes first.', DEMO].join('\n'),
});

export const PREGNANCY_HOME: readonly HomeItem[] = [
  ...weekItems,
  food('early', 'Food ideas for the first three months', ['Palak or methi roti: Folate', 'Idli, a small plate: Light, for small meals', 'Orange or amla: Vitamin C', 'Cooked moong sprouts: Folate, iron', 'Curd: Calcium, B12', 'Almonds and walnuts: Folate, good fats', 'Egg, cooked firm: Protein, B12'], 'Feeling sick? Try four to six small meals through the day instead of three big ones.'),
  food('middle', 'Food ideas for the middle three months', ['Dal with palak: Iron, folate', 'Guava: Vitamin C', 'Curd: Calcium, B12', 'Chana or rajma: Iron, protein', 'Orange or amla: Vitamin C', 'Methi roti: Iron, fibre', 'Egg, cooked firm: Protein, B12'], 'Have guava, amla or orange with your meal. Vitamin C helps your body use the iron in dal and leafy greens.'),
  food('late', 'Food ideas for the last three months', ['Khichdi with dal: Protein', 'Mixed vegetables: Fibre', 'Curd: Calcium, B12', 'Chana or rajma: Iron, protein', 'Guava: Vitamin C, fibre', 'Almonds and walnuts: Good fats', 'Egg, cooked firm: Protein, B12'], 'Fibre and plenty of water help with constipation. Try not to lie down straight after eating.'),
  {
    key: 'pregnancy-home-food-care', title: 'Foods to take care with', specialty: 'general-practice', sources: ['NHS_FOOD', 'NIN_PREGNANCY'],
    body: ['Raw milk: Choose pasteurised milk, and curd or paneer made from it.', 'Undercooked meat and fish: Cook them all the way through. Leave out liver and raw fish.', 'Runny eggs: Cook them until the white and yolk are firm.', 'Tea and coffee: Keep them low, and away from meals and iron tablets. Tea makes it harder for your body to take in iron.', 'Alcohol and tobacco: Leave them out. If that is hard, your care team can help.', DEMO].join('\n'),
  },
];

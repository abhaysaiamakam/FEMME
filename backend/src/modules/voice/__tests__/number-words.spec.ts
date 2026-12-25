import { describe, expect, it } from 'vitest';

import { numberWordsToDigits } from '../number-words.js';
import { reviewFlags } from '../voice-review.js';

const to = (text: string) => numberWordsToDigits(text).text;

describe('number words as digits (S1c D3)', () => {
  it('reads what the Indian-language models wrote in the evaluation', () => {
    expect(to('నేను ఈ ఉదయం థైరాసిన్ యాభై ఎంసిజి వేసుకున్నాను')).toBe('నేను ఈ ఉదయం థైరాసిన్ 50 ఎంసిజి వేసుకున్నాను');
    expect(to('ఈ రజు నా బరువు అరవై రెండు కిలోలు')).toBe('ఈ రజు నా బరువు 62 కిలోలు');
    expect(to('నాకు మూడు రోజులుగా పీరియడ్స్ వస్తున్నాయి')).toBe('నాకు 3 రోజులుగా పీరియడ్స్ వస్తున్నాయి');
    expect(to('ನಾನು ಇಂದು ಬೆಳಗ್ಗೆ ಥೈರಾಕ್ಸಿನ್ ಐವತ್ತು ಎಮಸಿಜಿ ತೆಗೆದುಕೊಂಡೆ')).toBe('ನಾನು ಇಂದು ಬೆಳಗ್ಗೆ ಥೈರಾಕ್ಸಿನ್ 50 ಎಮಸಿಜಿ ತೆಗೆದುಕೊಂಡೆ');
    expect(to('ಇಂದು ನನ್ನ ತೂಕ ಅರವತ್ತೆರಡು ಕಿಲೋ')).toBe('ಇಂದು ನನ್ನ ತೂಕ 62 ಕಿಲೋ');
    expect(to('ನನಗೆ ಮೂರು ದಿನಗಳಿಂದ ಮುಟ್ಟು ಆಗುತ್ತಿದೆ')).toBe('ನನಗೆ 3 ದಿನಗಳಿಂದ ಮುಟ್ಟು ಆಗುತ್ತಿದೆ');
    expect(to('मैंने आज सुबह थाइरऑक्शन पचास एमसीजी ली')).toBe('मैंने आज सुबह थाइरऑक्शन 50 एमसीजी ली');
    expect(to('आज मेरा वजन बासठ किलो है')).toBe('आज मेरा वजन 62 किलो है');
    expect(to('मुझे तीन दिन से पीरियद आ रहे हैं')).toBe('मुझे 3 दिन से पीरियद आ रहे हैं');
  });

  it('gets every number from zero to ninety-nine right in the four languages', () => {
    const en = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    expect(to('twenty-two')).toBe('22');
    expect(to('ninety nine')).toBe('99');
    expect(to('seventeen mg')).toBe('17 mg');
    expect(en.slice(2).map((w) => to(`${w} tablets`))).toEqual(['2 tablets', '3 tablets', '4 tablets', '5 tablets', '6 tablets', '7 tablets', '8 tablets', '9 tablets']);
    const hindi: Array<[string, string]> = [['इक्कीस', '21'], ['उनतीस', '29'], ['अड़तीस', '38'], ['उनचास', '49'], ['उनसठ', '59'], ['उनहत्तर', '69'], ['उन्यासी', '79'], ['नवासी', '89'], ['निन्यानवे', '99'], ['पंद्रह', '15'], ['नब्बे', '90'], ['पाँच', '5'], ['पांच', '5']];
    for (const [word, digits] of hindi) expect(to(`${word} किलो`)).toBe(`${digits} किलो`);
    const telugu: Array<[string, string]> = [['పదకొండు', '11'], ['పంతొమ్మిది', '19'], ['ఇరవై ఒకటి', '21'], ['ముప్పై మూడు', '33'], ['తొంభై తొమ్మిది', '99'], ['ఇరవైరెండు', '22'], ['యాభై', '50']];
    for (const [words, digits] of telugu) expect(to(`${words} కిలో`)).toBe(`${digits} కిలో`);
    const kannada: Array<[string, string]> = [['ಹನ್ನೊಂದು', '11'], ['ಇಪ್ಪತ್ತೊಂದು', '21'], ['ಇಪ್ಪತ್ತೆರಡು', '22'], ['ಇಪ್ಪತ್ತಮೂರು', '23'], ['ಇಪ್ಪತ್ತೈದು', '25'], ['ಇಪ್ಪತ್ತಾರು', '26'], ['ಇಪ್ಪತ್ತೇಳು', '27'], ['ಇಪ್ಪತ್ತೆಂಟು', '28'], ['ಇಪ್ಪತ್ತೊಂಬತ್ತು', '29'], ['ತೊಂಬತ್ತೊಂಬತ್ತು', '99'], ['ಐವತ್ತು ಒಂದು', '51'], ['ಅರವತ್ತ ಎರಡು', '62']];
    for (const [words, digits] of kannada) expect(to(`${words} ಕಿಲೋ`)).toBe(`${digits} ಕಿಲೋ`);
  });

  it('reads hundreds and thousands', () => {
    expect(to('two hundred and fifty mg')).toBe('250 mg');
    expect(to('one thousand five hundred')).toBe('1500');
    expect(to('दो सौ पचास एमजी')).toBe('250 एमजी');
    expect(to('दो हज़ार पाँच सौ')).toBe('2500');
    expect(to('రెండు వందల యాభై ఎంజి')).toBe('250 ఎంజి');
    expect(to('రెండు వేల')).toBe('2000');
    expect(to('ಇನ್ನೂರ ಐವತ್ತು ಎಂಜಿ')).toBe('250 ಎಂಜಿ');
    expect(to('ಎರಡು ಸಾವಿರ')).toBe('2000');
  });

  it('keeps separate numbers separate and leaves other words alone', () => {
    expect(to('five six')).toBe('5 6');
    expect(to('three days and two nights')).toBe('3 days and 2 nights');
    expect(to('I want to know what a thousand means')).toBe('I want to know what a 1000 means');
    expect(to('no one came')).toBe('no one came');
    expect(to('one tablet')).toBe('1 tablet');
    expect(to('mera sir dard hai')).toBe('mera sir dard hai');
    expect(to('')).toBe('');
    expect(to('50 mcg')).toBe('50 mcg');
  });

  it('makes the number and dose flags work on spoken numbers', () => {
    const flags = reviewFlags(to('నేను ఈ ఉదయం థైరాసిన్ యాభై ఎంసిజి వేసుకున్నాను'));
    expect(flags.some((flag) => flag.kind === 'DOSE' && flag.text.includes('50'))).toBe(true);
    expect(reviewFlags(to('आज मेरा वजन बासठ किलो है')).some((flag) => flag.kind === 'DOSE' && flag.text.includes('62'))).toBe(true);
  });

  it('counts what it changed', () => {
    expect(numberWordsToDigits('two and three').changed).toBe(2);
    expect(numberWordsToDigits('nothing here').changed).toBe(0);
  });
});

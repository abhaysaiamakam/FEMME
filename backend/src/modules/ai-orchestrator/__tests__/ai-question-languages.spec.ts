import { describe, expect, it } from 'vitest';

import { identifyNeeds } from '../ai-question.js';

/** M14.5 D18: a question about each part of the platform reaches the same kinds of records in Hindi, Telugu and Kannada as in English. */
const ASKS: Array<[string, string, string, string, string]> = [
  // [category, English, Hindi, Telugu, Kannada]
  ['LIFESTYLE', 'How has my sleep been?', 'मेरी नींद कैसी रही?', 'నా నిద్ర ఎలా ఉంది?', 'ನನ್ನ ನಿದ್ರೆ ಹೇಗಿದೆ?'],
  ['REPRODUCTIVE', 'When is my next period?', 'मेरा अगला पीरियड कब है?', 'నా తదుపరి నెలసరి ఎప్పుడు?', 'ನನ್ನ ಮುಂದಿನ ಮುಟ್ಟು ಯಾವಾಗ?'],
  ['PREGNANCY', 'How is my pregnancy going?', 'मेरी गर्भावस्था कैसी चल रही है?', 'నా గర్భం ఎలా ఉంది?', 'ನನ್ನ ಗರ್ಭಧಾರಣೆ ಹೇಗಿದೆ?'],
  ['CONDITIONS', 'Tell me about my thyroid', 'मेरे थायराइड के बारे में बताइए', 'నా థైరాయిడ్ గురించి చెప్పండి', 'ನನ್ನ ಥೈರಾಯ್ಡ್ ಬಗ್ಗೆ ಹೇಳಿ'],
  ['CONDITIONS', 'My migraine episodes', 'मेरा माइग्रेन', 'నా మైగ్రేన్', 'ನನ್ನ ಮೈಗ್ರೇನ್'],
  ['MEDICATIONS', 'What medicine do I take?', 'मैं कौन सी दवा लेती हूँ?', 'నేను ఏ మందులు తీసుకుంటాను?', 'ನಾನು ಯಾವ ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುತ್ತೇನೆ?'],
  ['LABS_AND_DOCUMENTS', 'Explain my report', 'मेरी रिपोर्ट समझाइए', 'నా రిపోర్ట్ వివరించండి', 'ನನ್ನ ವರದಿ ವಿವರಿಸಿ'],
  ['MEASUREMENTS', 'What is my weight trend?', 'मेरा वजन कैसा रहा?', 'నా బరువు ఎలా ఉంది?', 'ನನ್ನ ತೂಕ ಹೇಗಿದೆ?'],
];

describe('questions in Hindi, Telugu and Kannada reach the same records as in English (M14.5 D18)', () => {
  it.each(ASKS)('%s', (category, english, hindi, telugu, kannada) => {
    expect(identifyNeeds(english).categories).toContain(category);
    for (const question of [hindi, telugu, kannada]) expect(identifyNeeds(question).categories, question).toContain(category);
  });
});

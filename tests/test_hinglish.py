import unittest

from translit import to_hinglish, word_to_hinglish


class HinglishAccuracyTest(unittest.TestCase):
    def test_english_words_keep_english_spelling(self):
        cases = {
            "पुलिस": "police",
            "पुलीस": "police",  # long-vowel variant Whisper also writes
            "लोकेशन": "location",
            "बैलेंस": "balance",
            "मीडियम": "medium",
            "स्मॉल": "small",
            "फोल्ड": "fold",
            "सबटाइटल्स": "subtitles",
            "ब्राइटनेस": "brightness",
            "एडजस्ट": "adjust",
            "सिंबल": "symbol",
            "सेटिंग्स": "settings",
            "अपलोड": "upload",
            "थंबनेल": "thumbnail",
            "कैप्शन": "caption",
            "सीक्रेट": "secret",
            "हिडन": "hidden",
            "गेमप्ले": "gameplay",
            "वॉकथ्रू": "walkthrough",
            "बंकर": "bunker",
            "लियोनिडा": "leonida",
            "लूसिया": "lucia",
            "जेसन": "jason",
            "कंटेंट": "content",
            "क्रिएटर": "creator",
            "कॉपीराइट": "copyright",
            "क्लेम": "claim",
            "स्ट्राइक": "strike",
            "रेंडर": "render",
            "प्रीव्यू": "preview",
            "प्रोजेक्ट": "project",
            "बैकग्राउंड": "background",
            "वर्टिकल": "vertical",
            "चैलेंज": "challenge",
            "चैंपियन": "champion",
            "ट्रॉफी": "trophy",
            "अवॉर्ड": "award",
            "रोबरी": "robbery",
            "हीस्ट": "heist",
            "कंट्रोल": "control",
        }
        for devanagari, expected in cases.items():
            self.assertEqual(word_to_hinglish(devanagari), expected, devanagari)

    def test_hindi_words_stay_hindi(self):
        self.assertEqual(to_hinglish("मुझे घर जाना है"), "mujhe ghar jana hai")
        self.assertEqual(to_hinglish("यह बहुत अच्छा है"), "yeh bahut accha hai")
        self.assertEqual(word_to_hinglish("गाड़ी"), "gaadi")
        self.assertEqual(word_to_hinglish("भाई"), "bhai")


if __name__ == "__main__":
    unittest.main()

/* PlantRail interface language: English or Bangla (বাংলা).

   How it works: the page is written in English. In Bangla mode every text node and the placeholder / aria-label /
   title attributes are looked up here and replaced, and a MutationObserver does the same for everything app.js adds
   later (status, toasts, charts, alerts). Text that holds numbers is matched by the PATTERNS. Sentences with bold or
   code inside are marked data-i18n="key" in index.html and swapped as a whole (HTML below).
   The English original of every node is remembered, so switching back is exact.
   AI answers are not touched: their language is set separately ("Answer language" on the Diagnosis page).
   Digits stay Latin (0-9), as in most Bangladeshi apps. */
(function () {
  'use strict';

  const KEY = 'plantrail.ui';

  /* ---------------------------------------------------------------- exact strings */
  const EXACT = {
    // header, navigation, theme, alerts
    'Home': 'হোম', 'Diagnosis': 'রোগ নির্ণয়', 'Care': 'যত্ন', 'History': 'ইতিহাস',
    'Sections': 'বিভাগ', 'App sections': 'অ্যাপের বিভাগ', 'PlantRail home': 'PlantRail হোম',
    'Smart Plant Care': 'স্মার্ট গাছের যত্ন', 'Smart plant care': 'স্মার্ট গাছের যত্ন',
    'Controller': 'কন্ট্রোলার', 'Camera': 'ক্যামেরা', 'AI demo': 'এআই ডেমো', 'AI ready': 'এআই প্রস্তুত',
    'Main controller': 'মূল কন্ট্রোলার', 'AI diagnosis': 'এআই রোগ নির্ণয়',
    'Controller offline': 'কন্ট্রোলার অফলাইন', 'Camera offline': 'ক্যামেরা অফলাইন', 'Server offline': 'সার্ভার অফলাইন',
    'Switch to dark mode': 'ডার্ক মোডে যান', 'Switch to light mode': 'লাইট মোডে যান',
    'Dark mode': 'ডার্ক মোড', 'Light mode': 'লাইট মোড',
    'Alerts': 'সতর্কবার্তা', 'Mark all read': 'সব পড়া হয়েছে', 'Clear all': 'সব মুছুন',
    'Send test alert': 'পরীক্ষামূলক বার্তা পাঠান', 'Turn on browser notifications': 'ব্রাউজার নোটিফিকেশন চালু করুন',
    'Browser notifications are on.': 'ব্রাউজার নোটিফিকেশন চালু আছে।',
    'Browser notifications are on': 'ব্রাউজার নোটিফিকেশন চালু হয়েছে',
    'This browser cannot show notifications.': 'এই ব্রাউজার নোটিফিকেশন দেখাতে পারে না।',
    "Notifications are blocked: allow them in the browser's site settings (the icon left of the address).":
      'নোটিফিকেশন বন্ধ করা আছে: ব্রাউজারের সাইট সেটিংসে (ঠিকানার বাঁ পাশের আইকন) অনুমতি দিন।',
    'No alerts. You will be told here when a pot stays dry, a watering fails, a disease is found or the controller goes offline.':
      'কোনো সতর্কবার্তা নেই। কোনো টব শুকনো থাকলে, পানি দেওয়া ব্যর্থ হলে, রোগ ধরা পড়লে বা কন্ট্রোলার অফলাইন হলে এখানে জানানো হবে।',
    'Delete all alerts?': 'সব সতর্কবার্তা মুছবেন?',
    'Test alert': 'পরীক্ষামূলক সতর্কবার্তা',
    'If you can read this, PlantRail alerts reach you.': 'এটি পড়তে পারলে PlantRail-এর সতর্কবার্তা আপনার কাছে পৌঁছাচ্ছে।',
    'Test alert created (Telegram and e-mail are not set up)': 'পরীক্ষামূলক সতর্কবার্তা তৈরি হয়েছে (টেলিগ্রাম ও ই-মেইল সেট করা নেই)',
    'Watering or movement failed': 'পানি দেওয়া বা চলাচল ব্যর্থ হয়েছে',
    'The website cannot reach the ESP32 controller. Check its power and Wi-Fi.':
      'ওয়েবসাইট ESP32 কন্ট্রোলারের সাথে যোগাযোগ করতে পারছে না। এর বিদ্যুৎ ও ওয়াই-ফাই দেখুন।',
    'The controller reported an error.': 'কন্ট্রোলার একটি ত্রুটি জানিয়েছে।',

    // connection banner, status banners
    'Lost connection to the PlantRail server': 'PlantRail সার্ভারের সাথে সংযোগ বিচ্ছিন্ন',
    'Reconnecting automatically…': 'স্বয়ংক্রিয়ভাবে আবার যুক্ত হচ্ছে…',
    'Retry now': 'আবার চেষ্টা করুন', 'Trying…': 'চেষ্টা চলছে…',
    'This device is offline': 'এই ডিভাইসটি অফলাইন',
    'Check the Wi-Fi of this phone or PC. The page reconnects by itself.': 'এই ফোন বা পিসির ওয়াই-ফাই দেখুন। পেজটি নিজেই আবার যুক্ত হবে।',
    'Reconnected to the PlantRail server': 'PlantRail সার্ভারের সাথে আবার যুক্ত হয়েছে',
    'Cannot reach the PlantRail server': 'PlantRail সার্ভারে পৌঁছানো যাচ্ছে না',
    'The controller is offline. Check its power, the Wi-Fi and ESP32_URL in the .env file.':
      'কন্ট্রোলার অফলাইন। এর বিদ্যুৎ, ওয়াই-ফাই এবং .env ফাইলের ESP32_URL দেখুন।',
    'The rail is not set up yet. Open Care and use “Manual setup” (or “Calibrate rail”) so the carriage knows where the pots are.':
      'রেল এখনো সেট করা হয়নি। যত্ন পেজে গিয়ে “ম্যানুয়াল সেটআপ” (বা “রেল ক্যালিব্রেট”) করুন, যাতে ক্যারেজ টবগুলোর অবস্থান জানে।',

    // home
    'Scan Plants': 'গাছ স্ক্যান করুন', 'Fast': 'নিমেষে',
    'Identify leaves, spot disease and keep every pot watered. Automatically, in seconds.':
      'পাতা চিনুন, রোগ ধরুন আর প্রতিটি টবে সময়মতো পানি দিন। স্বয়ংক্রিয়ভাবে, কয়েক সেকেন্ডে।',
    'Scan a leaf': 'পাতা স্ক্যান করুন', 'Rail control': 'রেল নিয়ন্ত্রণ',
    'AI Plant Scan': 'এআই গাছ স্ক্যান', 'Leaf Scanner': 'পাতা স্ক্যানার', 'Disease Diagnosis': 'রোগ নির্ণয়',
    'Care Tips': 'যত্নের পরামর্শ', 'Care Tip': 'যত্নের পরামর্শ', 'Care tips': 'যত্নের পরামর্শ',
    'Live preview of the app': 'অ্যাপের লাইভ প্রিভিউ', 'Open care controls': 'যত্নের নিয়ন্ত্রণ খুলুন', 'Open history': 'ইতিহাস খুলুন',
    'Plant Identifier': 'গাছ শনাক্তকারী', 'Health Care': 'স্বাস্থ্য সেবা', 'No scan yet': 'এখনো স্ক্যান হয়নি',
    'Tap Scan to analyse': 'বিশ্লেষণের জন্য স্ক্যান চাপুন',
    'Water when the top inch of soil is dry.': 'মাটির উপরের এক ইঞ্চি শুকালে পানি দিন।',
    'Plant health overview': 'গাছের স্বাস্থ্য এক নজরে',
    'Pots needing water': 'পানি দরকার এমন টব', 'All pots are moist enough': 'সব টবে যথেষ্ট আর্দ্রতা আছে',
    'Plant health': 'গাছের স্বাস্থ্য', 'No scans': 'কোনো স্ক্যান নেই', 'Scan a leaf to check for disease': 'রোগ দেখতে একটি পাতা স্ক্যান করুন',
    'Waterings in 24 h': '24 ঘণ্টায় পানি দেওয়া', 'Last watered': 'শেষ পানি দেওয়া', 'Never': 'কখনো না', 'never': 'কখনো না',
    'since the controller started': 'কন্ট্রোলার চালুর পর থেকে', 'No watering needed yet': 'এখনো পানি লাগেনি',
    'Healthy': 'সুস্থ', 'Stressed': 'চাপগ্রস্ত', 'Diseased': 'রোগাক্রান্ত', 'Unknown': 'অজানা',
    'Soil moisture': 'মাটির আর্দ্রতা', 'moisture': 'আর্দ্রতা', 'Water now': 'এখনই পানি দিন',
    'No scan of this pot yet': 'এই টবের এখনো স্ক্যান হয়নি', 'Open this diagnosis': 'এই রোগ নির্ণয় খুলুন',
    'Needs water': 'পানি দরকার', 'Saturated': 'অতিরিক্ত ভেজা', 'No sensor': 'সেন্সর নেই', 'Offline': 'অফলাইন',
    'System': 'সিস্টেম', 'Carriage': 'ক্যারেজ', 'Ultrasonic': 'আল্ট্রাসনিক', 'Pump': 'পাম্প', 'IR sensors': 'IR সেন্সর',
    'Auto watering': 'স্বয়ংক্রিয় পানি', 'Wi-Fi': 'ওয়াই-ফাই',
    'Idle': 'প্রস্তুত', 'Homing': 'হোমে ফিরছে', 'Moving': 'চলছে', 'Watering': 'পানি দিচ্ছে', 'Calibrating': 'ক্যালিব্রেট করছে', 'Error': 'ত্রুটি',
    'idle': 'প্রস্তুত', 'homing': 'হোমে ফিরছে', 'moving': 'চলছে', 'watering': 'পানি দিচ্ছে', 'calibrating': 'ক্যালিব্রেট করছে', 'error': 'ত্রুটি',
    'ON': 'চালু', 'On': 'চালু', 'Off': 'বন্ধ', 'At Home': 'হোমে', 'At End': 'শেষ প্রান্তে', 'Between': 'মাঝখানে',
    'Strong': 'শক্তিশালী', 'Good': 'ভালো', 'Weak': 'দুর্বল', 'not homed': 'হোম সেট হয়নি', 'not calibrated': 'ক্যালিব্রেট হয়নি',
    'calibrate first': 'আগে ক্যালিব্রেট করুন', 'Check power, Wi-Fi and ESP32_URL': 'বিদ্যুৎ, ওয়াই-ফাই ও ESP32_URL দেখুন',
    'Healthier plants, happier you.': 'সুস্থ গাছ, খুশি আপনি।', 'Trusted by Plant Lovers': 'গাছপ্রেমীদের আস্থা',
    'PlantRail · ESP32 · AI vision (Gemini) ·': 'PlantRail · ESP32 · এআই দৃষ্টি (Gemini) ·',
    'Simulator mode': 'সিমুলেটর মোড', 'Install the PlantRail app': 'PlantRail অ্যাপ ইনস্টল করুন',
    'PlantRail is being installed': 'PlantRail ইনস্টল হচ্ছে',

    // controller messages (firmware / simulator)
    'Ready': 'প্রস্তুত', 'Stopped': 'থামানো হয়েছে', 'At home': 'হোমে আছে', 'At pot': 'টবের কাছে', 'Jog': 'সরানো হচ্ছে',
    'Jog done': 'সরানো শেষ', 'Watered': 'পানি দেওয়া হয়েছে', 'Calibrated': 'ক্যালিব্রেট হয়েছে', 'Homing queued': 'হোমে ফেরা সারিতে',
    'Calibration queued': 'ক্যালিব্রেশন সারিতে', 'Pump test': 'পাম্প পরীক্ষা', 'Jog queued': 'সরানো সারিতে',
    'Turntable sweep started': 'টার্নটেবিল ঘোরা শুরু হয়েছে', 'Home position set here (0)': 'এখানে হোম সেট হলো (0)',
    'Teaching finished: 3 pots saved': 'শেখানো শেষ: 3টি টব সংরক্ষিত', 'Settings saved': 'সেটিংস সংরক্ষিত', 'Done': 'সম্পন্ন',
    'Set the Home position first': 'আগে হোম অবস্থান সেট করুন',

    // diagnosis
    'The plant on the turntable is photographed from four sides, the AI finds the disease, explains it and suggests the treatment. Write it, or tap the microphone and speak in Bangla: the AI understands your voice.':
      'টার্নটেবিলের গাছটির চার দিক থেকে ছবি তোলা হয়, এআই রোগ খুঁজে বের করে, ব্যাখ্যা করে এবং চিকিৎসার পরামর্শ দেয়। লিখুন, অথবা মাইক্রোফোনে চাপ দিয়ে বাংলায় বলুন: এআই আপনার কণ্ঠ বোঝে।',
    'Pot': 'টব', 'Middle pot (2)': 'মাঝের টব (2)', 'Answer language': 'উত্তরের ভাষা', 'English': 'ইংরেজি', 'Live stream': 'লাইভ ভিডিও',
    'Live camera view': 'লাইভ ক্যামেরা', 'Tell what you see': 'আপনি কী দেখছেন বলুন',
    '(optional · type or speak, Bangla or English)': '(ঐচ্ছিক · লিখুন বা বলুন, বাংলা বা ইংরেজিতে)', 'Speak': 'বলুন',
    'Tap again to stop': 'থামাতে আবার চাপুন',
    '360° plant scan': '360° গাছ স্ক্যান', 'One photo': 'একটি ছবি', 'Upload photo': 'ছবি আপলোড',
    'Analysing…': 'বিশ্লেষণ চলছে…', 'Turning the plant and taking photos…': 'গাছ ঘুরিয়ে ছবি তোলা হচ্ছে…',
    'AI is in demo mode: add a free GEMINI_API_KEY to the .env file for real diagnoses.':
      'এআই ডেমো মোডে আছে: আসল রোগ নির্ণয়ের জন্য .env ফাইলে একটি বিনামূল্যের GEMINI_API_KEY দিন।',
    "Today's free AI budget is used up": 'আজকের বিনামূল্যের এআই সীমা শেষ',
    'Ready when you are': 'আপনি প্রস্তুত হলেই শুরু',
    'Demo result. Add a free GEMINI_API_KEY to the .env file for real AI diagnosis.':
      'ডেমো ফলাফল। আসল এআই রোগ নির্ণয়ের জন্য .env ফাইলে একটি বিনামূল্যের GEMINI_API_KEY দিন।',
    'The photo is not clear enough. Please retake it with better light and focus.':
      'ছবিটি যথেষ্ট পরিষ্কার নয়। ভালো আলো ও ফোকাসে আবার তুলুন।',
    'Unknown plant': 'অজানা গাছ', 'Read aloud': 'জোরে পড়ুন', 'Print / save PDF': 'প্রিন্ট / PDF সংরক্ষণ',
    'Disease details and treatment': 'রোগের বিবরণ ও চিকিৎসা', 'How to prevent it': 'কীভাবে প্রতিরোধ করবেন',
    'Seen:': 'দেখা গেছে:', 'Likely cause:': 'সম্ভাব্য কারণ:',
    'fungal': 'ছত্রাকজনিত', 'bacterial': 'ব্যাকটেরিয়াজনিত', 'viral': 'ভাইরাসজনিত', 'pest': 'পোকামাকড়', 'nutrient': 'পুষ্টির ঘাটতি',
    'water': 'পানি', 'light': 'আলো', 'other': 'অন্যান্য',
    'Low urgency': 'কম জরুরি', 'Act this week': 'এ সপ্তাহেই ব্যবস্থা নিন', 'Act today': 'আজই ব্যবস্থা নিন',
    'Delete this scan': 'এই স্ক্যান মুছুন', 'Ask about this result': 'এই ফলাফল নিয়ে প্রশ্ন করুন', 'Ask': 'জিজ্ঞাসা',
    'Recent scans': 'সাম্প্রতিক স্ক্যান', 'No scans yet.': 'এখনো কোনো স্ক্যান নেই।', 'upload': 'আপলোড', 'demo': 'ডেমো',
    'Scan complete': 'স্ক্যান সম্পন্ন', 'Scan deleted': 'স্ক্যান মুছে ফেলা হয়েছে', 'Deleted': 'মুছে ফেলা হয়েছে',
    'Delete this scan and its photos?': 'এই স্ক্যান ও এর ছবিগুলো মুছবেন?', 'Scanned photo': 'স্ক্যান করা ছবি',
    'Read aloud ': 'জোরে পড়ুন',
    'PlantRail · Plant diagnosis report': 'PlantRail · গাছের রোগ নির্ণয় রিপোর্ট',
    'Live stream is not available (simulator or no CAM_STREAM_URL)': 'লাইভ ভিডিও পাওয়া যাচ্ছে না (সিমুলেটর, অথবা CAM_STREAM_URL নেই)',
    'Could not open the live stream': 'লাইভ ভিডিও খোলা গেল না',
    'Allow the microphone in the browser address bar': 'ব্রাউজারের ঠিকানা বারে মাইক্রোফোনের অনুমতি দিন',
    'Nothing recorded: tap the microphone, speak, tap it again': 'কিছু রেকর্ড হয়নি: মাইক্রোফোনে চাপুন, বলুন, আবার চাপুন',
    'The AI is listening to your voice…': 'এআই আপনার কণ্ঠ শুনছে…',
    'This browser cannot read aloud': 'এই ব্রাউজার জোরে পড়তে পারে না',
    'No Bangla voice found on this computer (Microsoft Edge usually has one). Using the default voice.':
      'এই কম্পিউটারে বাংলা কণ্ঠ পাওয়া যায়নি (Microsoft Edge-এ সাধারণত থাকে)। সাধারণ কণ্ঠ ব্যবহার হচ্ছে।',
    'Voice input needs Chrome or Edge, or the free GEMINI_API_KEY for AI voice': 'ভয়েস ইনপুটের জন্য Chrome বা Edge, অথবা এআই ভয়েসের জন্য বিনামূল্যের GEMINI_API_KEY লাগবে',
    'Voice input works on http://localhost:8000 (on the PC), not on a phone over Wi-Fi': 'ভয়েস ইনপুট http://localhost:8000-এ (পিসিতে) কাজ করে, ওয়াই-ফাই দিয়ে ফোনে নয়',
    'Could not read the recording - try again': 'রেকর্ডিং পড়া গেল না - আবার চেষ্টা করুন',
    'The AI took too long to answer - try again': 'এআই উত্তর দিতে বেশি সময় নিয়েছে - আবার চেষ্টা করুন',
    'The AI could not understand the recording': 'এআই রেকর্ডিংটি বুঝতে পারেনি',

    // care
    'Rail & Watering': 'রেল ও পানি দেওয়া',
    'The carriage travels between the Home and End IR sensors. The ultrasonic sensor finds the pots; soil sensors decide when to water.':
      'ক্যারেজ হোম ও এন্ড IR সেন্সরের মাঝে চলাচল করে। আল্ট্রাসনিক সেন্সর টবগুলো খুঁজে পায়; মাটির সেন্সর ঠিক করে কখন পানি দিতে হবে।',
    'Rail with carriage, ultrasonic sensor and three pots': 'ক্যারেজ, আল্ট্রাসনিক সেন্সর ও তিনটি টবসহ রেল',
    'IR 1 (Home)': 'IR 1 (হোম)', 'IR 2 (End)': 'IR 2 (এন্ড)', 'Rail movement': 'রেলের দিক', 'scanning': 'স্ক্যান করছে',
    'Calibrate rail': 'রেল ক্যালিব্রেট', 'Water dry pots now': 'শুকনো টবে এখনই পানি', 'Stop': 'থামুন',
    'The carriage will travel the whole rail to find the pots. Continue?': 'টব খুঁজতে ক্যারেজ পুরো রেল ঘুরে আসবে। চালিয়ে যাবেন?',
    'Manual setup': 'ম্যানুয়াল সেটআপ', 'no ultrasonic or End sensor needed': 'আল্ট্রাসনিক বা এন্ড সেন্সর লাগবে না',
    'Carriage position': 'ক্যারেজের অবস্থান', 'steps': 'ধাপ',
    '① Set Home here': '① এখানে হোম সেট করুন', 'Set End here (optional)': 'এখানে এন্ড সেট করুন (ঐচ্ছিক)', '③ Finish': '③ শেষ করুন',
    '◀ moves towards Home, ▶ towards End. Each press moves the carriage and stops it at a sensor if it reaches one.':
      '◀ হোমের দিকে, ▶ এন্ডের দিকে সরায়। প্রতিবার চাপলে ক্যারেজ সরে, আর কোনো সেন্সরে পৌঁছালে থেমে যায়।',
    'Pots': 'টব', 'Enabled': 'চালু', 'Water when moisture is below': 'আর্দ্রতা এর নিচে নামলে পানি', 'Pump time': 'পাম্প চলার সময়',
    'seconds': 'সেকেন্ড', 'Go to pot': 'টবে যান', 'Set dry': 'শুকনো সেট', 'Set wet': 'ভেজা সেট', 'raw': 'কাঁচা মান', 'distance': 'দূরত্ব',
    'Hold the sensor in the AIR first': 'আগে সেন্সরটি বাতাসে ধরুন', 'Put the sensor in WATER first': 'আগে সেন্সরটি পানিতে রাখুন',
    'Soil sensors: calibrate all three together': 'মাটির সেন্সর: তিনটি একসাথে ক্যালিব্রেট করুন',
    'Set dry (all 3, in air)': 'শুকনো সেট (3টিই, বাতাসে)', 'Set wet (all 3, in water)': 'ভেজা সেট (3টিই, পানিতে)',
    'Save settings': 'সেটিংস সংরক্ষণ',
    'Are all 3 sensors held in the AIR (dry, not touching anything)?': '3টি সেন্সরই কি বাতাসে ধরা আছে (শুকনো, কিছু স্পর্শ করছে না)?',
    'Are all 3 sensors standing in WATER up to the white line?': '3টি সেন্সরই কি সাদা দাগ পর্যন্ত পানিতে আছে?',
    'Dry level saved for all 3 sensors': '3টি সেন্সরের শুকনো মান সংরক্ষিত', 'Wet level saved for all 3 sensors': '3টি সেন্সরের ভেজা মান সংরক্ষিত',
    'Behaviour': 'আচরণ', 'Check soil every': 'মাটি পরীক্ষা প্রতি', 'min': 'মিনিট', 'Wait before re-watering': 'আবার পানি দেওয়ার আগে অপেক্ষা',
    'Nozzle offset': 'নজল অফসেট', 'Pot detection': 'টব শনাক্তকরণ', 'cm change': 'cm পরিবর্তন', 'Pots are': 'টবগুলো',
    'closer than the base': 'ভিত্তির চেয়ে কাছে', 'lower than the base': 'ভিত্তির চেয়ে নিচে',
    'Return home after watering': 'পানি দেওয়ার পর হোমে ফিরুন', 'Yes': 'হ্যাঁ', 'No': 'না',
    'Check for the pot with ultrasonic before watering': 'পানি দেওয়ার আগে আল্ট্রাসনিক দিয়ে টব আছে কিনা দেখুন',
    'Relay type': 'রিলের ধরন', 'Active-HIGH (pin HIGH = pump ON)': 'Active-HIGH (পিন HIGH = পাম্প চালু)',
    'Active-LOW (pin LOW = pump ON)': 'Active-LOW (পিন LOW = পাম্প চালু)', 'Active-LOW + 10k pull-up resistor': 'Active-LOW + 10k পুল-আপ রেজিস্টর',
    'Carriage speed': 'ক্যারেজের গতি', 'steps/s': 'ধাপ/সে', 'Scan speed': 'স্ক্যানের গতি',
    "Relay type: if the pump never starts, switch this and press Save. Disconnect the pump power while you experiment and watch the relay's red LED: it must be OFF when the pump is idle. Speeds: if the carriage stalls (the step counter moves but the carriage does not), lower them.":
      'রিলের ধরন: পাম্প কখনো চালু না হলে এটি বদলে সংরক্ষণ চাপুন। পরীক্ষার সময় পাম্পের বিদ্যুৎ খুলে রাখুন এবং রিলের লাল LED দেখুন: পাম্প বন্ধ থাকলে এটি নিভে থাকতে হবে। গতি: ক্যারেজ আটকে গেলে (ধাপ গণনা বাড়ে কিন্তু ক্যারেজ নড়ে না) গতি কমান।',
    'Nozzle offset: if the water lands beside the pot, move the carriage with this value (positive = towards End).':
      'নজল অফসেট: পানি টবের পাশে পড়লে এই মান দিয়ে ক্যারেজ সরান (ধনাত্মক = এন্ডের দিকে)।',
    'Calibration scan': 'ক্যালিব্রেশন স্ক্যান', 'Reload': 'আবার লোড',
    'Distance seen by the ultrasonic sensor along the rail. The three shaded blocks are the detected pots. If the count is wrong, adjust “Pot detection” above and calibrate again.':
      'রেল বরাবর আল্ট্রাসনিক সেন্সরের মাপা দূরত্ব। ছায়াযুক্ত তিনটি অংশ হলো শনাক্ত হওয়া টব। সংখ্যা ভুল হলে উপরের “টব শনাক্তকরণ” ঠিক করে আবার ক্যালিব্রেট করুন।',
    'Ultrasonic scan along the rail': 'রেল বরাবর আল্ট্রাসনিক স্ক্যান',
    'No scan data yet. Press “Calibrate rail” to scan.': 'এখনো স্ক্যানের ডেটা নেই। স্ক্যান করতে “রেল ক্যালিব্রেট” চাপুন।',
    'Scan data is not available (controller offline).': 'স্ক্যানের ডেটা পাওয়া যাচ্ছে না (কন্ট্রোলার অফলাইন)।',
    'Bring-up tools': 'প্রাথমিক পরীক্ষার টুল', 'Direction test': 'দিক পরীক্ষা', 'Turntable (lower motor)': 'টার্নটেবিল (নিচের মোটর)',
    '360° sweep': '360° ঘোরা',
    'Wi-Fi of the boards': 'বোর্ডগুলোর ওয়াই-ফাই', 'Refresh': 'রিফ্রেশ',
    'Controller (rail, pump, soil)': 'কন্ট্রোলার (রেল, পাম্প, মাটি)', 'Camera (ESP32-CAM)': 'ক্যামেরা (ESP32-CAM)',
    'Connected to': 'সংযুক্ত:', 'not reachable': 'পৌঁছানো যাচ্ছে না',
    'Setup mode: it opened its own Wi-Fi PlantRail-Setup': 'সেটআপ মোড: এটি নিজের ওয়াই-ফাই PlantRail-Setup খুলেছে',
    'Choose a network…': 'নেটওয়ার্ক বেছে নিন…', 'Scan': 'খুঁজুন', 'Scanning…': 'খুঁজছে…',
    'or type the Wi-Fi name': 'অথবা ওয়াই-ফাইয়ের নাম লিখুন', 'Wi-Fi password': 'ওয়াই-ফাই পাসওয়ার্ড',
    'Connect controller to this Wi-Fi': 'কন্ট্রোলারকে এই ওয়াই-ফাইতে যুক্ত করুন', 'Connect camera to this Wi-Fi': 'ক্যামেরাকে এই ওয়াই-ফাইতে যুক্ত করুন',
    'Choose or type the Wi-Fi name first': 'আগে ওয়াই-ফাইয়ের নাম বেছে নিন বা লিখুন',
    'Sent. The board restarts and joins the new Wi-Fi in about 20 seconds.': 'পাঠানো হয়েছে। বোর্ডটি আবার চালু হয়ে প্রায় 20 সেকেন্ডে নতুন ওয়াই-ফাইতে যুক্ত হবে।',

    // history
    'Time range': 'সময়সীমা', '6 h': '6 ঘণ্টা', '24 h': '24 ঘণ্টা', '7 d': '7 দিন', 'Export CSV': 'CSV ডাউনলোড',
    'Clear chart data': 'চার্টের ডেটা মুছুন', 'Soil moisture over time': 'সময়ের সাথে মাটির আর্দ্রতা',
    'Collecting data. The server stores one reading per minute while the controller is online.':
      'ডেটা জমা হচ্ছে। কন্ট্রোলার অনলাইন থাকলে সার্ভার প্রতি মিনিটে একটি মাপ রাখে।',
    'Trends': 'প্রবণতা', 'Days shown': 'দেখানো দিন', 'Water used': 'ব্যবহৃত পানি', 'Water used per day': 'প্রতিদিন ব্যবহৃত পানি',
    'Shown as pump seconds. Measure your pump (run "Pump 5 s" into a measuring cup) and set PUMP_ML_PER_SEC in .env to see millilitres.':
      'পাম্প চলার সেকেন্ডে দেখানো হচ্ছে। মিলিলিটারে দেখতে পাম্পটি মাপুন (মাপার কাপে "পাম্প 5 সে" চালান) এবং .env-এ PUMP_ML_PER_SEC দিন।',
    'Plant health timeline': 'গাছের স্বাস্থ্যের সময়রেখা', 'Other': 'অন্যান্য',
    'Every dot is one diagnosis. Click a dot to open it.': 'প্রতিটি বিন্দু একটি রোগ নির্ণয়। খুলতে বিন্দুতে চাপ দিন।',
    'Activity': 'কার্যকলাপ', 'Clear activity': 'কার্যকলাপ মুছুন', 'No activity yet.': 'এখনো কোনো কার্যকলাপ নেই।',
    'Automatic check': 'স্বয়ংক্রিয় পরীক্ষা', 'Rail calibrated': 'রেল ক্যালিব্রেট হয়েছে',
    'Carriage moved - going Home': 'ক্যারেজ সরানো হয়েছে - হোমে ফিরছে', 'Position recovered': 'অবস্থান ফিরে পাওয়া গেছে',
    'Scans': 'স্ক্যান', 'Delete all scans': 'সব স্ক্যান মুছুন', 'Nothing to export yet': 'ডাউনলোড করার মতো কিছু এখনো নেই',
    'Delete ALL scans and their photos? This cannot be undone.': 'সব স্ক্যান ও তাদের ছবি মুছবেন? এটি আর ফেরানো যাবে না।',
    'Clear the whole activity list? This cannot be undone.': 'পুরো কার্যকলাপের তালিকা মুছবেন? এটি আর ফেরানো যাবে না।',
    'Clear all soil moisture chart data? This cannot be undone.': 'মাটির আর্দ্রতার সব চার্ট ডেটা মুছবেন? এটি আর ফেরানো যাবে না।',
    'just now': 'এইমাত্র',
  };

  /* ---------------------------------------------------------------- strings with numbers / names inside */
  const T = (x) => tr(x) ?? x;
  const PATTERNS = [
    [/^(\d+) min ago$/, '$1 মিনিট আগে'],
    [/^(\d+) h ago$/, '$1 ঘণ্টা আগে'],
    [/^(\d+) d ago$/, '$1 দিন আগে'],
    [/^Pot (\d)$/i, 'টব $1'],
    [/^Scan pot (\d)$/, 'টব $1 স্ক্যান করুন'],
    [/^(② )?Save pot (\d)$/, (m) => `${m[1] || ''}টব ${m[2]} সংরক্ষণ`],
    [/^Last watered: (.+)$/, (m) => 'শেষ পানি: ' + T(m[1])],
    [/^Waters below (\d+)%( \(disabled\))?$/, (m) => `${m[1]}%-এর নিচে নামলে পানি${m[2] ? ' (বন্ধ)' : ''}`],
    [/^(\d+) waterings? in 24 h$/, '24 ঘণ্টায় $1 বার পানি'],
    [/^(\d+) waterings?$/, '$1 বার পানি'],
    [/^Next check in (\d+) min$/, '$1 মিনিট পরে পরবর্তী পরীক্ষা'],
    [/^(\d+) steps$/, '$1 ধাপ'],
    [/^empty base ([\d.]+) cm$/, 'খালি ভিত্তি $1 cm'],
    [/^Pot (\d) at (\d+)%$/, 'টব $1: $2%'],
    [/^Pot (\d): (\d+)$/, 'টব $1: $2'],
    [/^(\d+) (healthy|stressed|diseased)$/, (m) => `${m[1]}টি ${T(m[2][0].toUpperCase() + m[2].slice(1))}`],
    [/^(.+) \(latest scan of (\d+) pots?\)$/, (m) => `${T(m[1])} (${m[2]}টি টবের সর্বশেষ স্ক্যান)`],
    [/^(\d+) sensors? not reading$/, '$1টি সেন্সর মান দিচ্ছে না'],
    [/^Watered pot (\d)$/, 'টব $1-এ পানি দেওয়া হয়েছে'],
    [/^watered pot (\d)$/, 'টব $1-এ পানি'],
    [/^Pump started, pot (\d)$/, 'পাম্প চালু, টব $1'],
    [/^(\d+) s of water$/, '$1 সেকেন্ড পানি'],
    [/^soil was at (\d+)%$/, 'মাটি ছিল $1%'],
    [/^(\d+) s$/, '$1 সে'],
    [/^Pump (\d+) s$/, 'পাম্প $1 সে'],
    [/^(\d+) pot\(s\) below threshold$/, '$1টি টব সীমার নিচে'],
    [/^Rail (\d+) steps$/, 'রেল $1 ধাপ'],
    [/^Moving to pot (\d)$/, 'টব $1-এর দিকে যাচ্ছে'],
    [/^Watering pot (\d)( queued)?$/, (m) => `টব ${m[1]}-এ পানি দেওয়া${m[2] ? ' সারিতে' : ' হচ্ছে'}`],
    [/^(\d+) pot\(s\) queued$/, '$1টি টব সারিতে'],
    [/^Rotating (-?\d+) deg$/, '$1° ঘুরছে'],
    [/^Saved (dry|wet) for pot (\d)$/, (m) => `টব ${m[2]}-এর ${m[1] === 'dry' ? 'শুকনো' : 'ভেজা'} মান সংরক্ষিত`],
    [/^Pot (\d) saved at (\d+) steps$/, 'টব $1 সংরক্ষিত ($2 ধাপ)'],
    [/^End saved at (\d+) steps$/, 'এন্ড সংরক্ষিত ($1 ধাপ)'],
    [/^Auto watering (on|off)$/i, (m) => 'স্বয়ংক্রিয় পানি ' + (m[1].toLowerCase() === 'on' ? 'চালু' : 'বন্ধ')],
    [/^Identification (\d+)%$/, 'শনাক্তকরণ $1%'],
    [/^photo (good|fair|poor|n\/a)$/, (m) => 'ছবি ' + ({ good: 'ভালো', fair: 'মোটামুটি', poor: 'খারাপ', 'n/a': 'অজানা' })[m[1]]],
    [/^Diagnosis by (Google Gemini|Claude) \((.+?)\)\.(?: Automatic scan every ([\d.]+) h\.)?$/,
      (m) => `রোগ নির্ণয় করছে ${m[1]} (${m[2]})।${m[3] ? ` প্রতি ${m[3]} ঘণ্টায় স্বয়ংক্রিয় স্ক্যান।` : ''}`],
    [/^AI requests left today: (\d+) of (\d+)$/, 'আজ এআই অনুরোধ বাকি: $2-এর মধ্যে $1'],
    [/^resets in (\d+) h (\d+) min$/, '$1 ঘণ্টা $2 মিনিট পরে নতুন করে শুরু'],
    [/^A 360° scan \(4 photos\), a single photo, a question and a voice clip each use 1 request\. Photos sent today: (\d+)\. Per minute: (\d+) of (\d+) left\.( \(limits read from Google\)| \(limits set in \.env; see aistudio\.google\.com\/rate-limit\))$/,
      (m) => `একটি 360° স্ক্যান (4টি ছবি), একটি ছবি, একটি প্রশ্ন বা একটি ভয়েস ক্লিপ, প্রতিটিতে 1টি অনুরোধ লাগে। আজ পাঠানো ছবি: ${m[1]}। প্রতি মিনিটে ${m[3]}-এর মধ্যে ${m[2]}টি বাকি।${/Google/.test(m[4]) ? ' (সীমা Google থেকে পড়া)' : ' (সীমা .env-এ দেওয়া; aistudio.google.com/rate-limit দেখুন)'}`],
    [/^Controller (\d+\.\d+\.\d+\.\d+)$/, 'কন্ট্রোলার $1'],
    [/^Controller error: (.*)$/, (m) => 'কন্ট্রোলারে ত্রুটি: ' + T(m[1])],
    [/^Reconnecting automatically…(?: \((\d+) (s|min)\))? Is the server still running on the PC\?$/,
      (m) => `স্বয়ংক্রিয়ভাবে আবার যুক্ত হচ্ছে…${m[1] ? ` (${m[1]} ${m[2] === 's' ? 'সে' : 'মিনিট'})` : ''} পিসিতে সার্ভার কি এখনো চলছে?`],
    [/^Home ([●○])\s+End ([●○])$/, 'হোম $1  এন্ড $2'],
    [/^IR 1 ([●○])\s+IR 2 ([●○])$/, 'IR 1 $1  IR 2 $2'],
    [/^home not set$/, 'হোম সেট হয়নি'],
    [/^signal (-?\d+) dBm$/, 'সিগন্যাল $1 dBm'],
    [/^(\d+) networks found$/, '$1টি নেটওয়ার্ক পাওয়া গেছে'],
    [/^Now at (-?\d+)° from its start position\.$/, 'এখন শুরুর অবস্থান থেকে $1°-এ।'],
    [/^Sweeping… now at (-?\d+)°\.$/, 'ঘুরছে… এখন $1°-এ।'],
    [/^No watering in the last (\d+) days\.$/, 'গত $1 দিনে পানি দেওয়া হয়নি।'],
    [/^No diagnoses in the last (\d+) days\. Scan a plant on the Diagnosis page\.$/, 'গত $1 দিনে কোনো রোগ নির্ণয় হয়নি। রোগ নির্ণয় পেজে একটি গাছ স্ক্যান করুন।'],
    [/^Based on a pump flow of ([\d.]+) ml per second \(PUMP_ML_PER_SEC in \.env\)\.$/, 'পাম্পের প্রবাহ প্রতি সেকেন্ডে $1 ml ধরে হিসাব (.env-এর PUMP_ML_PER_SEC)।'],
    [/^Pot (\d): (\d+) (s|ml) \((\d+) waterings?\)$/, (m) => `টব ${m[1]}: ${m[2]} ${m[3] === 's' ? 'সে' : 'ml'} (${m[4]} বার পানি)`],
    [/^(.+) \(demo\)$/, (m) => T(m[1]) + ' (ডেমো)'],
    [/^Alerts, (\d+) unread$/, 'সতর্কবার্তা, $1টি অপঠিত'],
    [/^(Telegram|E-mail) (on|off)$/, (m) => `${m[1] === 'Telegram' ? 'টেলিগ্রাম' : 'ই-মেইল'} ${m[2] === 'on' ? 'চালু' : 'বন্ধ'}`],
    [/^Pot (\d) is dry$/, 'টব $1 শুকিয়ে গেছে'],
    [/^Soil moisture is (\d+)% \(waters below (\d+)%\)( and Auto watering has not fixed it)?\.$/,
      (m) => `মাটির আর্দ্রতা ${m[1]}% (${m[2]}%-এর নিচে পানি দেয়)${m[3] ? ', আর স্বয়ংক্রিয় পানিতেও ঠিক হয়নি' : ''}।`],
    [/^Disease found: (.+)$/, 'রোগ পাওয়া গেছে: $1'],
    [/^Downloaded (\S+) \((\d+) rows?\)$/, 'ডাউনলোড হয়েছে $1 ($2 সারি)'],
    [/^Scan from (.+?)(?: · Pot (\d))? · printed (.+)$/, (m) => `স্ক্যানের সময় ${m[1]}${m[2] ? ` · টব ${m[2]}` : ''} · প্রিন্ট ${m[3]}`],
    [/^Pot (\d) is at (\d+)%\. It will be watered at the next check, or tap Water now\.$/,
      'টব $1-এর আর্দ্রতা $2%। পরের পরীক্ষায় পানি দেওয়া হবে, অথবা এখনই পানি দিন চাপুন।'],
    [/^(\d+) days$/, '$1 দিন'],
    [/^Test alert: (.*)$/, (m) => 'পরীক্ষামূলক সতর্কবার্তা: ' + m[1]],
    [/^Voice input stopped: (.*)$/, 'ভয়েস ইনপুট থেমে গেছে: $1'],
    [/^Connect the (controller|camera) to "(.+)"\? It restarts now\. Use a network this PC is on too, otherwise this page cannot reach it any more\.$/,
      (m) => `${m[1] === 'camera' ? 'ক্যামেরাকে' : 'কন্ট্রোলারকে'} "${m[2]}"-এ যুক্ত করবেন?\n\nএটি এখনই আবার চালু হবে। এমন নেটওয়ার্ক বেছে নিন যেটিতে এই পিসিও আছে, নইলে এই পেজ আর এর সাথে যোগাযোগ করতে পারবে না।`],
  ];

  /* ---------------------------------------------------------------- whole sentences with <b>, <em>, <code> */
  const HTML = {
    diagEmpty: '<b>360° গাছ স্ক্যান</b> চাপুন: টার্নটেবিল গাছটিকে +180° ঘুরিয়ে ফিরিয়ে আনে, তারপর -180° ঘুরিয়ে ফিরিয়ে আনে, আর ক্যামেরা চার দিক থেকে ছবি তোলে।',
    teach1: 'ক্যারেজটিকে <b>হোম</b> প্রান্তে (IR 1-এর পাশে) সরিয়ে <b>এখানে হোম সেট করুন</b> চাপুন।',
    teach2: '<b>টব 1</b>-এর মাঝ বরাবর সরিয়ে <b>টব 1 সংরক্ষণ</b> চাপুন। টব 2 ও টব 3-এর জন্যও একই কাজ করুন (প্রতিটি হোম থেকে আরও দূরে)।',
    teach3: '<b>শেষ করুন</b> চাপুন। এখন ক্যারেজ প্রতিটি টবে গিয়ে পানি দিতে পারবে।',
    soilCal: '<b>1.</b> 3টি সেন্সর মাটি থেকে তুলে <em>বাতাসে</em> ধরুন (কিছু স্পর্শ না করে), 5 সেকেন্ড অপেক্ষা করে <em>শুকনো সেট</em> চাপুন। <b>2.</b> সাদা দাগ পর্যন্ত এক গ্লাস পানিতে রাখুন, 5 সেকেন্ড অপেক্ষা করে <em>ভেজা সেট</em> চাপুন। এর আগে শতাংশগুলো শুধু আন্দাজ এবং টবভেদে আলাদা হয়।',
    dirTest: 'ধনাত্মক মান ক্যারেজকে অবশ্যই <em>এন্ডের দিকে</em> সরাবে। না হলে config.h-এ <code>INVERT_RAIL_DIR</code> সেট করুন।',
    pumpTest: 'না সরিয়েই পাম্প চালায়। বন্ধ অবস্থায় পাম্প অবশ্যই <em>বন্ধ</em> থাকবে; চললে <code>PUMP_ACTIVE_LOW</code> উল্টে দিন।',
    turnTest: '<em>360° ঘোরা</em>: এক দিকে 180° ঘুরে মাঝে ফেরে, অন্য দিকে 180° ঘুরে আবার মাঝে ফেরে। তার কখনো অর্ধেক পাকের বেশি মোচড়ায় না।<span id="turnDeg"></span>',
    wifiHint: 'রি-ফ্ল্যাশ না করেই এখান থেকে কন্ট্রোলার বা ক্যামেরার ওয়াই-ফাই নেটওয়ার্ক বদলান। বোর্ডটি আবার চালু হয়ে নতুন নেটওয়ার্কে যুক্ত হয়; নাম বা পাসওয়ার্ড ভুল হলে আগের নেটওয়ার্কে ফিরে যায়। কোনো নেটওয়ার্কে যুক্ত হতে না পারলে বোর্ডটি নিজের ওয়াই-ফাই <b>PlantRail-Setup</b> খোলে (পাসওয়ার্ড <b>plantrail1</b>): ফোন দিয়ে এতে যুক্ত হয়ে <b>192.168.4.1</b> খুলুন।',
  };

  /* ---------------------------------------------------------------- engine */
  function tr(s) {
    const k = String(s).replace(/\s+/g, ' ').trim();
    if (!k) return null;
    if (Object.prototype.hasOwnProperty.call(EXACT, k)) return EXACT[k] === k ? null : EXACT[k];
    for (const [re, rep] of PATTERNS) {
      const m = k.match(re);
      if (m) return typeof rep === 'function' ? rep(m) : k.replace(re, rep);
    }
    if (k.startsWith('· ')) { const r = tr(k.slice(2)); return r == null ? null : '· ' + r; }
    if (k.includes(' · ')) {   // "5 s · soil was at 35%", "1 h ago · Pot 1 · demo" ...
      const parts = k.split(' · ');
      const out = parts.map((p) => tr(p) ?? p);
      return out.some((o, i) => o !== parts[i]) ? out.join(' · ') : null;
    }
    return null;
  }

  let lang = (() => {
    let v = null;
    try { v = localStorage.getItem(KEY); } catch { /* storage blocked */ }
    if (v === 'bn' || v === 'en') return v;
    return /^bn\b/i.test(navigator.language || '') ? 'bn' : 'en';
  })();

  const textOrig = new WeakMap();   // text node -> { en, bn }
  const attrOrig = new WeakMap();   // element   -> { attr: { en, bn } }
  const htmlOrig = new WeakMap();   // [data-i18n] element -> its English HTML
  const ATTRS = ['placeholder', 'aria-label', 'title'];
  const SKIP = 'script,style,textarea,code,[data-i18n-skip]';

  function doText(n) {
    const p = n.parentElement;
    if (!p || p.closest(SKIP)) return;
    const cur = n.nodeValue;
    const rec = textOrig.get(n);
    if (lang === 'en') {
      if (rec && cur === rec.bn && rec.en !== cur) n.nodeValue = rec.en;
      return;
    }
    if (rec && cur === rec.bn) return;   // already Bangla
    if (!/[A-Za-z]/.test(cur)) return;
    const bn = tr(cur);
    if (bn == null) return;
    const m = cur.match(/^(\s*)[\s\S]*?(\s*)$/);
    const out = m[1] + bn + m[2];
    if (out === cur) return;             // same in both languages (ESP32-CAM ...): nothing to do
    textOrig.set(n, { en: cur, bn: out });
    n.nodeValue = out;
  }

  function doAttrs(el) {
    let recs = attrOrig.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      const rec = recs && recs[a];
      if (lang === 'en') { if (rec && cur === rec.bn && rec.en !== cur) el.setAttribute(a, rec.en); continue; }
      if (rec && cur === rec.bn) continue;
      const bn = tr(cur);
      if (bn == null || bn === cur) continue;
      if (!recs) { recs = {}; attrOrig.set(el, recs); }
      recs[a] = { en: cur, bn };
      el.setAttribute(a, bn);
    }
  }

  function doHtml(el) {
    const key = el.getAttribute('data-i18n');
    if (!HTML[key]) return;
    const isBn = el.getAttribute('data-i18n-state') === 'bn';
    if ((lang === 'bn') === isBn) return;
    // keep any live child the app fills in (e.g. the turntable angle) across the swap
    const live = el.querySelector('[id]');
    if (lang === 'bn') {
      htmlOrig.set(el, el.innerHTML);
      el.innerHTML = HTML[key];
    } else {
      el.innerHTML = htmlOrig.get(el) ?? el.innerHTML;
    }
    if (live) { const slot = el.querySelector('#' + CSS.escape(live.id)); if (slot) slot.replaceWith(live); }
    el.setAttribute('data-i18n-state', lang);
  }

  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1) return;
    if (root.matches('[data-i18n]')) doHtml(root);
    root.querySelectorAll('[data-i18n]').forEach(doHtml);
    if (root.matches(ATTRS.map((a) => `[${a}]`).join(','))) doAttrs(root);
    root.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(',')).forEach(doAttrs);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) doText(n);
  }

  const listeners = [];
  function apply() {
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle('lang-bn', lang === 'bn');
    walk(document.body);
    const b = document.getElementById('langBtn');
    if (b) {
      const toBn = lang === 'en';
      b.textContent = toBn ? 'বাং' : 'EN';
      b.setAttribute('lang', toBn ? 'bn' : 'en');
      b.setAttribute('aria-label', toBn ? 'বাংলায় দেখুন' : 'Show in English');
      b.title = toBn ? 'বাংলায় দেখুন' : 'Show in English';
      attrOrig.delete(b);   // the button labels itself
    }
  }

  function setLang(l) {
    if (l !== 'en' && l !== 'bn') return;
    lang = l;
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
    apply();
    listeners.forEach((fn) => { try { fn(l); } catch { /* one listener must not stop the others */ } });
  }

  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes' && m.target.id !== 'langBtn') doAttrs(m.target);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  window.PR_I18N = {
    get lang() { return lang; },
    t: (s) => (lang === 'bn' ? (tr(s) ?? s) : s),
    locale: () => (lang === 'bn' ? 'bn-BD-u-nu-latn' : undefined),   // Bangla month / day names, Latin digits
    set: setLang,
    onChange: (fn) => listeners.push(fn),
  };

  document.getElementById('langBtn')?.addEventListener('click', () => setLang(lang === 'en' ? 'bn' : 'en'));
  apply();
})();

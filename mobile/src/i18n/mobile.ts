/** App-only strings (the shared web dictionaries cover nav, POS, quick notes, pending, login) */
const mobile = {
  en: {
    signInTitle: 'Sign in to PharmaSmart', email: 'Email', password: 'Password', signIn: 'Sign in', signingIn: 'Signing in…',
    home: { greeting: 'Hello', pending: 'pending notes', review: 'Review', quick: 'Quick actions', sell: 'New sale', note: 'Voice note', stock: 'Check stock', dues: 'Customer dues' },
    sell: { scan: 'Scan', addItems: 'Search or scan to add medicines', customer: 'Customer (optional)', walkIn: 'Walk-in', complete: 'Complete sale', completing: 'Saving…',
      share: 'Send bill on WhatsApp', newSale: 'New sale', done: 'Sale saved', offlineSaved: 'No internet — saved to Pending Sales. It will sync when you are back online.', rxTitle: 'Prescription needed' },
    note: { tap: 'Tap the mic and say what was sold', listening: 'Listening… stop talking when done', saved: 'Saved to Pending Sales', queued: 'Saved offline — will sync automatically', recent: 'Recent notes', type: 'Or type and press send' },
    stock: { search: 'Search medicine, salt or barcode', low: 'Low', expiring: 'Expiring', all: 'All', inStock: 'in stock', substitutes: 'Same salt', noSubs: 'No in-stock medicine with the same salt', noSalt: 'Add the generic (salt) name to this medicine on the website to see substitutes' },
    more: { language: 'Language', pending: 'Pending sales', customers: 'Customers & dues', website: 'Open full PharmaSmart (reports, settings)', logout: 'Log out', offlineQueue: 'waiting to sync', syncNow: 'Sync now', version: 'Version' },
    dues: { title: 'Customer dues', remind: 'Remind', none: 'No pending dues' },
    offline: 'Offline', retry: 'Retry',
  },
  te: {
    signInTitle: 'PharmaSmart లో లాగిన్ అవ్వండి', email: 'ఈమెయిల్', password: 'పాస్‌వర్డ్', signIn: 'లాగిన్', signingIn: 'లాగిన్ అవుతోంది…',
    home: { greeting: 'నమస్తే', pending: 'పెండింగ్ నోట్లు', review: 'చూడండి', quick: 'త్వరిత చర్యలు', sell: 'కొత్త బిల్', note: 'వాయిస్ నోట్', stock: 'స్టాక్ చూడండి', dues: 'కస్టమర్ బాకీలు' },
    sell: { scan: 'స్కాన్', addItems: 'మందులు జోడించడానికి వెతకండి లేదా స్కాన్ చేయండి', customer: 'కస్టమర్ (ఐచ్ఛికం)', walkIn: 'సాధారణ కస్టమర్', complete: 'బిల్ పూర్తి చేయి', completing: 'సేవ్ అవుతోంది…',
      share: 'WhatsApp లో బిల్ పంపు', newSale: 'కొత్త బిల్', done: 'బిల్ సేవ్ అయింది', offlineSaved: 'ఇంటర్నెట్ లేదు — పెండింగ్ అమ్మకాల్లో సేవ్ అయింది. ఆన్‌లైన్ వచ్చాక సింక్ అవుతుంది.', rxTitle: 'ప్రిస్క్రిప్షన్ అవసరం' },
    note: { tap: 'మైక్ నొక్కి ఏం అమ్మారో చెప్పండి', listening: 'వింటోంది… పూర్తయ్యాక ఆపండి', saved: 'పెండింగ్ అమ్మకాల్లో సేవ్ అయింది', queued: 'ఆఫ్‌లైన్‌లో సేవ్ — తర్వాత సింక్ అవుతుంది', recent: 'ఇటీవలి నోట్లు', type: 'లేదా టైప్ చేసి పంపండి' },
    stock: { search: 'మందు, సాల్ట్ లేదా బార్‌కోడ్ వెతకండి', low: 'తక్కువ', expiring: 'గడువు', all: 'అన్నీ', inStock: 'స్టాక్‌లో', substitutes: 'అదే సాల్ట్', noSubs: 'అదే సాల్ట్ ఉన్న మందు స్టాక్‌లో లేదు', noSalt: 'ప్రత్యామ్నాయాలు చూడటానికి వెబ్‌సైట్‌లో ఈ మందుకు జెనరిక్ (సాల్ట్) పేరు జోడించండి' },
    more: { language: 'భాష', pending: 'పెండింగ్ అమ్మకాలు', customers: 'కస్టమర్లు & బాకీలు', website: 'పూర్తి PharmaSmart తెరవండి (రిపోర్టులు, సెట్టింగ్స్)', logout: 'లాగ్ అవుట్', offlineQueue: 'సింక్ కోసం వేచి ఉన్నాయి', syncNow: 'ఇప్పుడు సింక్', version: 'వెర్షన్' },
    dues: { title: 'కస్టమర్ బాకీలు', remind: 'గుర్తు చేయి', none: 'బాకీలు లేవు' },
    offline: 'ఆఫ్‌లైన్', retry: 'మళ్ళీ ప్రయత్నించు',
  },
  hi: {
    signInTitle: 'PharmaSmart में लॉगिन करें', email: 'ईमेल', password: 'पासवर्ड', signIn: 'लॉगिन', signingIn: 'लॉगिन हो रहा है…',
    home: { greeting: 'नमस्ते', pending: 'पेंडिंग नोट', review: 'देखें', quick: 'झटपट काम', sell: 'नया बिल', note: 'वॉइस नोट', stock: 'स्टॉक देखें', dues: 'ग्राहक बकाया' },
    sell: { scan: 'स्कैन', addItems: 'दवाइयाँ जोड़ने के लिए खोजें या स्कैन करें', customer: 'ग्राहक (वैकल्पिक)', walkIn: 'सामान्य ग्राहक', complete: 'बिल पूरा करें', completing: 'सेव हो रहा है…',
      share: 'WhatsApp पर बिल भेजें', newSale: 'नया बिल', done: 'बिल सेव हुआ', offlineSaved: 'इंटरनेट नहीं — पेंडिंग बिक्री में सेव हुआ। ऑनलाइन होने पर सिंक होगा।', rxTitle: 'पर्चा ज़रूरी' },
    note: { tap: 'माइक दबाकर बताइए क्या बिका', listening: 'सुन रहा है… बोलना ख़त्म हो तो रुकिए', saved: 'पेंडिंग बिक्री में सेव हुआ', queued: 'ऑफ़लाइन सेव — बाद में सिंक होगा', recent: 'हाल के नोट', type: 'या लिखकर भेजें' },
    stock: { search: 'दवा, सॉल्ट या बारकोड खोजें', low: 'कम', expiring: 'एक्सपायरी', all: 'सभी', inStock: 'स्टॉक में', substitutes: 'वही सॉल्ट', noSubs: 'वही सॉल्ट वाली कोई दवा स्टॉक में नहीं', noSalt: 'विकल्प देखने के लिए वेबसाइट पर इस दवा का जेनेरिक (सॉल्ट) नाम जोड़ें' },
    more: { language: 'भाषा', pending: 'पेंडिंग बिक्री', customers: 'ग्राहक और बकाया', website: 'पूरा PharmaSmart खोलें (रिपोर्ट, सेटिंग्स)', logout: 'लॉग आउट', offlineQueue: 'सिंक का इंतज़ार', syncNow: 'अभी सिंक करें', version: 'वर्ज़न' },
    dues: { title: 'ग्राहक बकाया', remind: 'याद दिलाएँ', none: 'कोई बकाया नहीं' },
    offline: 'ऑफ़लाइन', retry: 'फिर कोशिश करें',
  },
};

export default mobile;

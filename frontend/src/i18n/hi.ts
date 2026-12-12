import type { Dict } from './en';

/** Hindi — everyday counter language; familiar English terms (Stock, Bill, GST, MRP) kept as staff use them */
const hi: Dict = {
  lang: { en: 'English', te: 'తెలుగు', hi: 'हिन्दी', label: 'भाषा' },
  common: {
    save: 'सेव करें', cancel: 'रद्द करें', close: 'बंद करें', edit: 'बदलें', delete: 'हटाएँ', discard: 'हटाएँ',
    acknowledge: 'स्वीकार करें', loading: 'लोड हो रहा है…', search: 'खोजें', viewAll: 'सभी देखें', logout: 'लॉग आउट', clear: 'साफ़ करें',
  },
  nav: {
    dashboard: 'डैशबोर्ड', masterDashboard: 'मास्टर डैशबोर्ड', branches: 'ब्रांच', allBranches: 'सभी ब्रांच', plans: 'सब्सक्रिप्शन प्लान',
    inventory: 'स्टॉक', expiry: 'एक्सपायरी केंद्र', ledger: 'स्टॉक लेजर', counts: 'स्टॉक गिनती', transfers: 'ब्रांच ट्रांसफर', purchasePlan: 'खरीद योजना', assistant: 'PharmaSmart से पूछें', subscription: 'सदस्यता', crm: 'ग्राहक देखभाल', productMaster: 'उत्पाद मास्टर', allMedicines: 'सभी दवाइयाँ', stockAlerts: 'स्टॉक अलर्ट', batches: 'बैच प्रबंधन', stockAdjustments: 'स्टॉक समायोजन',
    sales: 'बिक्री', allSales: 'सभी बिक्री', newSale: 'नया बिल / POS', pendingSales: 'पेंडिंग बिक्री',
    purchases: 'खरीद', allPurchases: 'सभी खरीद', newPurchase: 'नई खरीद', purchaseOrders: 'परचेज़ ऑर्डर',
    customers: 'ग्राहक', suppliers: 'सप्लायर', employees: 'कर्मचारी', hr: 'HR और वेतन', finance: 'हिसाब', reports: 'रिपोर्ट', auditLog: 'ऑडिट लॉग', settings: 'सेटिंग्स',
    home: 'होम', sell: 'बेचें', stock: 'स्टॉक', more: 'और',
  },
  header: { search: 'दवाइयाँ, ग्राहक खोजें...', notifications: 'सूचनाएँ', noNotifications: 'कोई सूचना नहीं', newSale: 'नया बिल' },
  dash: {
    title: 'डैशबोर्ड', newSale: 'नया बिल', todaysSales: 'आज की बिक्री', transactions: 'बिल', due: 'बकाया',
    cashCollected: 'मिला नकद', paidToday: 'आज भुगतान', outstanding: 'बकाया राशि', monthSales: 'इस महीने की बिक्री', invoices: 'बिल',
    purchases: 'खरीद', medicines: 'दवाइयाँ', expired: 'एक्सपायर', lowStockAlerts: 'कम स्टॉक', customers: 'ग्राहक',
    totalRegistered: 'कुल पंजीकृत', suppliers: 'सप्लायर', todaysPurchases: 'आज की खरीद', purchaseAmount: 'खरीद राशि',
    stockAlerts: 'स्टॉक अलर्ट', lowStock: 'कम स्टॉक', expiringSoon: 'जल्द एक्सपायर', allHealthy: 'सारा स्टॉक ठीक है',
    noExpiry: 'कोई एक्सपायरी समस्या नहीं', noSalesToday: 'आज अभी कोई बिक्री नहीं', invoice: 'बिल', customer: 'ग्राहक', amount: 'राशि',
    status: 'स्थिति', date: 'तारीख़',
  },
  pos: {
    title: 'बिलिंग (POS)', subtitle: 'दवाइयाँ जोड़ें और भुगतान लें', search: 'दवा खोजें या बारकोड स्कैन करें...', scan: 'कैमरे से बारकोड स्कैन करें',
    clearCart: 'कार्ट खाली करें', cart: 'कार्ट', cartEmpty: 'कार्ट खाली है', cartEmptyHint: 'ऊपर दवा खोजकर जोड़ें',
    medicine: 'दवा', qty: 'मात्रा', rate: 'दर', disc: 'छूट%', total: 'कुल', items: 'आइटम',
    customer: 'ग्राहक', searchCustomer: 'ग्राहक खोजें... (F3)', walkIn: 'सामान्य ग्राहक हो तो खाली छोड़ें',
    payment: 'भुगतान', subtotal: 'उप-योग', extraDisc: 'अतिरिक्त छूट', paymentMode: 'भुगतान का तरीका', paidAmount: 'भुगतान राशि',
    cash: 'नकद', upi: 'UPI', card: 'कार्ड', cheque: 'चेक', mixed: 'मिश्रित', paid: 'भुगतान', partial: 'आंशिक', credit: 'उधार',
    due: 'बकाया', needCustomer: 'उधार बिल के लिए ग्राहक चुनें', completeSale: 'बिल पूरा करें', updating: 'गणना हो रही है…',
    taxable: 'कर योग्य मूल्य', inclGst: 'CGST + SGST सहित', inclIgst: 'IGST सहित',
    prescription: 'पर्चा', rxRequiredFor: 'इसके लिए ज़रूरी', patientName: 'मरीज़ का नाम *', age: 'उम्र', phone: 'फ़ोन',
    selectDoctor: 'डॉक्टर चुनें — या नीचे लिखें', doctorName: 'डॉक्टर का नाम *', doctorAddress: 'डॉक्टर का पता *', rxNumber: 'Rx नंबर', addRx: 'पर्चे का विवरण जोड़ें',
    sameSalt: 'वही सॉल्ट', seeSubstitutes: 'विकल्प देखें →', out: 'ख़त्म', inStock: 'स्टॉक में', saleDone: 'बिल पूरा हुआ!',
    shortcuts: { search: 'खोजें / स्कैन', pick: 'आइटम चुनें', customer: 'ग्राहक', discount: 'छूट', paid: 'भुगतान', complete: 'बिल पूरा', clear: 'खोज साफ़' },
  },
  quick: {
    title: 'झटपट बिक्री नोट', subtitle: 'बोलिए — पेंडिंग बिक्री में अपने आप सेव हो जाएगा', tap: 'दबाकर बोलें: “Dolo 650 10 qty and Pan 40 2 strips”',
    listening: 'सुन रहा है… बोलना ख़त्म हो तो रुक जाइए', saving: 'सेव हो रहा है…', noVoice: 'आवाज़ के लिए Chrome चाहिए — नीचे लिखकर Enter दबाएँ',
    saved: 'पेंडिंग बिक्री में सेव हुआ', pickLater: 'बाद में चुनें', undo: 'वापस लें', type: 'या लिखें: Dolo 650 10 qty and Crocin 2', review: 'पेंडिंग बिक्री देखें',
  },
  pending: {
    title: 'पेंडिंग बिक्री', subtitle: 'काउंटर से झटपट नोट। स्वीकार करने पर बिल बनेगा और स्टॉक घटेगा।',
    tabPending: 'पेंडिंग', tabDone: 'स्वीकृत', tabDiscarded: 'हटाए गए', ackAll: 'सभी स्वीकार करें', ackSelected: 'चुने हुए स्वीकार करें',
    paidCash: 'नकद भुगतान', paidUpi: 'UPI भुगतान', paidCard: 'कार्ड भुगतान', notedBy: 'नोट किया', notMatched: 'मेल नहीं मिला',
    empty: 'कोई पेंडिंग नोट नहीं। आवाज़ से बिक्री नोट करने के लिए नीचे दाईं ओर माइक बटन दबाएँ।',
  },
  login: {
    welcome: 'फिर से स्वागत है', subtitle: 'जारी रखने के लिए अपने खाते में लॉगिन करें', email: 'ईमेल', password: 'पासवर्ड',
    passwordPh: 'अपना पासवर्ड डालें', forgot: 'पासवर्ड भूल गए?', signIn: 'लॉगिन करें',
  },
};

export default hi;

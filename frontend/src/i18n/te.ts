import type { Dict } from './en';

/** Telugu — everyday counter language; familiar English terms (Stock, Bill, GST, MRP) kept as staff use them */
const te: Dict = {
  lang: { en: 'English', te: 'తెలుగు', hi: 'हिन्दी', label: 'భాష' },
  common: {
    save: 'సేవ్ చేయండి', cancel: 'రద్దు', close: 'మూసివేయి', edit: 'మార్చు', delete: 'తొలగించు', discard: 'తీసివేయి',
    acknowledge: 'ఆమోదించు', loading: 'లోడ్ అవుతోంది…', search: 'వెతకండి', viewAll: 'అన్నీ చూడండి', logout: 'లాగ్ అవుట్', clear: 'క్లియర్',
  },
  nav: {
    dashboard: 'డాష్‌బోర్డ్', masterDashboard: 'మాస్టర్ డాష్‌బోర్డ్', branches: 'బ్రాంచ్‌లు', allBranches: 'అన్ని బ్రాంచ్‌లు', plans: 'సబ్‌స్క్రిప్షన్ ప్లాన్లు',
    inventory: 'స్టాక్', expiry: 'గడువు కేంద్రం', ledger: 'స్టాక్ లెడ్జర్', counts: 'స్టాక్ లెక్కింపు', transfers: 'బ్రాంచ్ బదిలీలు', purchasePlan: 'కొనుగోలు ప్రణాళిక', assistant: 'PharmaSmart ని అడగండి', subscription: 'సబ్‌స్క్రిప్షన్', crm: 'కస్టమర్ సంరక్షణ', productMaster: 'ఉత్పత్తి మాస్టర్', allMedicines: 'అన్ని మందులు', stockAlerts: 'స్టాక్ హెచ్చరికలు', batches: 'బ్యాచ్ నిర్వహణ', stockAdjustments: 'స్టాక్ సర్దుబాటు',
    sales: 'అమ్మకాలు', allSales: 'అన్ని అమ్మకాలు', newSale: 'కొత్త బిల్ / POS', pendingSales: 'పెండింగ్ అమ్మకాలు',
    purchases: 'కొనుగోళ్లు', allPurchases: 'అన్ని కొనుగోళ్లు', newPurchase: 'కొత్త కొనుగోలు', purchaseOrders: 'పర్చేస్ ఆర్డర్లు',
    customers: 'కస్టమర్లు', suppliers: 'సప్లయర్లు', employees: 'ఉద్యోగులు', hr: 'HR & జీతాలు', finance: 'ఖాతాలు', reports: 'రిపోర్టులు', auditLog: 'ఆడిట్ లాగ్', settings: 'సెట్టింగ్స్',
    home: 'హోమ్', sell: 'అమ్మండి', stock: 'స్టాక్', more: 'మరిన్ని',
  },
  header: { search: 'మందులు, కస్టమర్లను వెతకండి...', notifications: 'నోటిఫికేషన్లు', noNotifications: 'నోటిఫికేషన్లు లేవు', newSale: 'కొత్త బిల్' },
  dash: {
    title: 'డాష్‌బోర్డ్', newSale: 'కొత్త బిల్', todaysSales: 'ఈరోజు అమ్మకాలు', transactions: 'బిల్లులు', due: 'బాకీ',
    cashCollected: 'వసూలైన నగదు', paidToday: 'ఈరోజు చెల్లింపు', outstanding: 'రావాల్సింది', monthSales: 'ఈ నెల అమ్మకాలు', invoices: 'బిల్లులు',
    purchases: 'కొనుగోళ్లు', medicines: 'మందులు', expired: 'గడువు ముగిసినవి', lowStockAlerts: 'తక్కువ స్టాక్', customers: 'కస్టమర్లు',
    totalRegistered: 'మొత్తం నమోదైనవి', suppliers: 'సప్లయర్లు', todaysPurchases: 'ఈరోజు కొనుగోళ్లు', purchaseAmount: 'కొనుగోలు మొత్తం',
    stockAlerts: 'స్టాక్ హెచ్చరికలు', lowStock: 'తక్కువ స్టాక్', expiringSoon: 'త్వరలో గడువు', allHealthy: 'స్టాక్ అంతా బాగుంది',
    noExpiry: 'గడువు సమస్యలు లేవు', noSalesToday: 'ఈరోజు ఇంకా అమ్మకాలు లేవు', invoice: 'బిల్', customer: 'కస్టమర్', amount: 'మొత్తం',
    status: 'స్థితి', date: 'తేదీ',
  },
  pos: {
    title: 'బిల్లింగ్ (POS)', subtitle: 'మందులు జోడించి చెల్లింపు తీసుకోండి', search: 'మందు వెతకండి లేదా బార్‌కోడ్ స్కాన్ చేయండి...', scan: 'కెమెరాతో బార్‌కోడ్ స్కాన్',
    clearCart: 'కార్ట్ ఖాళీ చేయి', cart: 'కార్ట్', cartEmpty: 'కార్ట్ ఖాళీగా ఉంది', cartEmptyHint: 'పైన మందు వెతికి జోడించండి',
    medicine: 'మందు', qty: 'సంఖ్య', rate: 'ధర', disc: 'తగ్గింపు%', total: 'మొత్తం', items: 'ఐటమ్స్',
    customer: 'కస్టమర్', searchCustomer: 'కస్టమర్ వెతకండి... (F3)', walkIn: 'సాధారణ కస్టమర్ అయితే ఖాళీగా వదలండి',
    payment: 'చెల్లింపు', subtotal: 'ఉప మొత్తం', extraDisc: 'అదనపు తగ్గింపు', paymentMode: 'చెల్లింపు విధానం', paidAmount: 'చెల్లించిన మొత్తం',
    cash: 'నగదు', upi: 'UPI', card: 'కార్డ్', cheque: 'చెక్', mixed: 'మిశ్రమ', paid: 'చెల్లించారు', partial: 'కొంత', credit: 'అప్పు',
    due: 'బాకీ', needCustomer: 'అప్పు బిల్ కోసం కస్టమర్‌ను ఎంచుకోండి', completeSale: 'బిల్ పూర్తి చేయి', updating: 'లెక్కిస్తోంది…',
    taxable: 'పన్ను విధించదగిన విలువ', inclGst: 'CGST + SGST కలిపి', inclIgst: 'IGST కలిపి',
    prescription: 'ప్రిస్క్రిప్షన్', rxRequiredFor: 'దీనికి తప్పనిసరి', patientName: 'రోగి పేరు *', age: 'వయస్సు', phone: 'ఫోన్',
    selectDoctor: 'డాక్టర్‌ను ఎంచుకోండి — లేదా క్రింద టైప్ చేయండి', doctorName: 'డాక్టర్ పేరు *', doctorAddress: 'డాక్టర్ చిరునామా *', rxNumber: 'Rx నంబర్', addRx: 'ప్రిస్క్రిప్షన్ వివరాలు జోడించు',
    sameSalt: 'అదే సాల్ట్', seeSubstitutes: 'ప్రత్యామ్నాయాలు చూడండి →', out: 'లేదు', inStock: 'స్టాక్‌లో', saleDone: 'బిల్ పూర్తయింది!',
    shortcuts: { search: 'వెతుకు / స్కాన్', pick: 'ఐటమ్ ఎంచుకో', customer: 'కస్టమర్', discount: 'తగ్గింపు', paid: 'చెల్లింపు', complete: 'బిల్ పూర్తి', clear: 'వెతుకు క్లియర్' },
  },
  quick: {
    title: 'త్వరిత అమ్మకం నోట్', subtitle: 'మాట్లాడండి — పెండింగ్ అమ్మకాల్లో దానంతట అదే సేవ్ అవుతుంది', tap: 'నొక్కి చెప్పండి: “Dolo 650 10 qty and Pan 40 2 strips”',
    listening: 'వింటోంది… పూర్తయ్యాక మాట్లాడటం ఆపండి', saving: 'సేవ్ అవుతోంది…', noVoice: 'వాయిస్‌కు Chrome కావాలి — క్రింద టైప్ చేసి Enter నొక్కండి',
    saved: 'పెండింగ్ అమ్మకాల్లో సేవ్ అయింది', pickLater: 'తర్వాత ఎంచుకోండి', undo: 'రద్దు చేయి', type: 'లేదా టైప్ చేయండి: Dolo 650 10 qty and Crocin 2', review: 'పెండింగ్ అమ్మకాలు చూడండి',
  },
  pending: {
    title: 'పెండింగ్ అమ్మకాలు', subtitle: 'కౌంటర్ నుండి త్వరిత నోట్లు. ఆమోదిస్తే బిల్ తయారై స్టాక్ తగ్గుతుంది.',
    tabPending: 'పెండింగ్', tabDone: 'ఆమోదించినవి', tabDiscarded: 'తీసివేసినవి', ackAll: 'అన్నీ ఆమోదించు', ackSelected: 'ఎంచుకున్నవి ఆమోదించు',
    paidCash: 'నగదు చెల్లింపు', paidUpi: 'UPI చెల్లింపు', paidCard: 'కార్డ్ చెల్లింపు', notedBy: 'నమోదు చేసినవారు', notMatched: 'సరిపోలలేదు',
    empty: 'పెండింగ్ నోట్లు లేవు. వాయిస్‌తో అమ్మకం నమోదు చేయడానికి కుడి క్రింద మైక్ బటన్ నొక్కండి.',
  },
  login: {
    welcome: 'మళ్ళీ స్వాగతం', subtitle: 'కొనసాగించడానికి మీ ఖాతాలోకి లాగిన్ అవ్వండి', email: 'ఈమెయిల్', password: 'పాస్‌వర్డ్',
    passwordPh: 'మీ పాస్‌వర్డ్ ఇవ్వండి', forgot: 'పాస్‌వర్డ్ మర్చిపోయారా?', signIn: 'లాగిన్',
  },
};

export default te;

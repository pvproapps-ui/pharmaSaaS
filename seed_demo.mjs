// Demo data seeder for VSKP Pharmacy branch
const BASE = 'https://pharmasmart.online/api';
const BID = 'cmnlbvwu10009jq9yllteosmu';

async function login() {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@vizagsmart.com', password: 'Admin@123456' }),
  });
  const d = await res.json();
  return d.data.accessToken;
}

function headers(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function post(token, path, body) {
  const res = await fetch(`${BASE}${path}?branchId=${BID}`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify(body),
  });
  const d = await res.json();
  if (!d.success) { console.error('FAIL', path, d.message); return null; }
  return d.data;
}

async function run() {
  console.log('🔑 Logging in...');
  const token = await login();

  // ── SUPPLIERS ─────────────────────────────────────────────────────────────
  console.log('\n📦 Creating suppliers...');
  const [s1, s2, s3] = await Promise.all([
    post(token, '/suppliers', { name: 'Sun Pharma Distributors', contact: '9876543210', email: 'sunpharma@dist.com', address: 'Dwaraka Nagar, Visakhapatnam', gstin: '37AABCS1681G1ZK', openingBalance: 0 }),
    post(token, '/suppliers', { name: 'Cipla Medical Supplies', contact: '9823456780', email: 'cipla@medsupply.com', address: 'MVP Colony, Visakhapatnam', gstin: '37AABCC4849H1ZM', openingBalance: 0 }),
    post(token, '/suppliers', { name: 'Mankind Pharma Ltd', contact: '9701234567', email: 'mankind@pharma.com', address: 'Maddilapalem, Visakhapatnam', gstin: '37AABCM5921F1ZX', openingBalance: 0 }),
  ]);
  console.log('  ✅', s1.name, s2.name, s3.name);

  // ── MEDICINES ─────────────────────────────────────────────────────────────
  console.log('\n💊 Creating medicines...');
  const medicines = [
    { productName: 'Paracetamol 500mg', genericName: 'Paracetamol', form: 'Tablet', strength: '500mg', manufacturer: 'Sun Pharma', supplierId: s1.id, tradePrice: 2.50, mrp: 6.00, instock: 500, batchNo: 'SUN2024001', expireDate: '2027-06-30', hsnCode: '30049099', gstRate: 5, shortStock: 50 },
    { productName: 'Amoxicillin 500mg', genericName: 'Amoxicillin', form: 'Capsule', strength: '500mg', manufacturer: 'Cipla', supplierId: s2.id, tradePrice: 8.00, mrp: 18.00, instock: 300, batchNo: 'CIP2024002', expireDate: '2027-03-31', hsnCode: '29411010', gstRate: 12, shortStock: 30 },
    { productName: 'Metformin 500mg', genericName: 'Metformin HCl', form: 'Tablet', strength: '500mg', manufacturer: 'Mankind', supplierId: s3.id, tradePrice: 3.00, mrp: 8.00, instock: 400, batchNo: 'MAN2024003', expireDate: '2027-09-30', hsnCode: '30049011', gstRate: 5, shortStock: 40 },
    { productName: 'Cetirizine 10mg', genericName: 'Cetirizine HCl', form: 'Tablet', strength: '10mg', manufacturer: 'Sun Pharma', supplierId: s1.id, tradePrice: 1.50, mrp: 4.00, instock: 600, batchNo: 'SUN2024004', expireDate: '2027-12-31', hsnCode: '30049099', gstRate: 5, shortStock: 60 },
    { productName: 'Omeprazole 20mg', genericName: 'Omeprazole', form: 'Capsule', strength: '20mg', manufacturer: 'Cipla', supplierId: s2.id, tradePrice: 5.00, mrp: 12.00, instock: 250, batchNo: 'CIP2024005', expireDate: '2027-06-30', hsnCode: '29339990', gstRate: 12, shortStock: 25 },
    { productName: 'Azithromycin 250mg', genericName: 'Azithromycin', form: 'Tablet', strength: '250mg', manufacturer: 'Mankind', supplierId: s3.id, tradePrice: 12.00, mrp: 25.00, instock: 200, batchNo: 'MAN2024006', expireDate: '2027-04-30', hsnCode: '29419010', gstRate: 12, shortStock: 20 },
    { productName: 'Amlodipine 5mg', genericName: 'Amlodipine Besylate', form: 'Tablet', strength: '5mg', manufacturer: 'Sun Pharma', supplierId: s1.id, tradePrice: 2.00, mrp: 5.00, instock: 350, batchNo: 'SUN2024007', expireDate: '2027-08-31', hsnCode: '29349990', gstRate: 5, shortStock: 35 },
    { productName: 'Pantoprazole 40mg', genericName: 'Pantoprazole', form: 'Tablet', strength: '40mg', manufacturer: 'Cipla', supplierId: s2.id, tradePrice: 6.00, mrp: 15.00, instock: 280, batchNo: 'CIP2024008', expireDate: '2027-05-31', hsnCode: '29339990', gstRate: 12, shortStock: 30 },
    { productName: 'Vitamin D3 60000IU', genericName: 'Cholecalciferol', form: 'Capsule', strength: '60000IU', manufacturer: 'Mankind', supplierId: s3.id, tradePrice: 18.00, mrp: 40.00, instock: 150, batchNo: 'MAN2024009', expireDate: '2026-12-31', hsnCode: '29362290', gstRate: 12, shortStock: 15 },
    { productName: 'Dolo 650', genericName: 'Paracetamol', form: 'Tablet', strength: '650mg', manufacturer: 'Micro Labs', supplierId: s1.id, tradePrice: 3.50, mrp: 8.50, instock: 800, batchNo: 'MIC2024010', expireDate: '2027-10-31', hsnCode: '30049099', gstRate: 5, shortStock: 100 },
  ];

  const meds = [];
  for (const m of medicines) {
    const med = await post(token, '/medicines', m);
    if (med) { meds.push(med); console.log('  ✅', med.productName); }
  }

  // ── PURCHASES (3) ─────────────────────────────────────────────────────────
  console.log('\n🛒 Creating purchases...');

  const pur1 = await post(token, '/purchases', {
    supplierId: s1.id,
    invoiceNo: 'SUN-INV-2024-001',
    purchaseDate: '2026-03-01',
    grandTotal: 4150,
    totalDiscount: 0,
    cgstAmount: 99,
    sgstAmount: 99,
    items: [
      { medicineId: meds[0].id, qty: 500, supplierPrice: 2.50, mrp: 6.00, batchNo: 'SUN2024001', expireDate: '2027-06-30', hsnCode: '30049099', gstRate: 5, totalAmount: 1250 },
      { medicineId: meds[3].id, qty: 600, supplierPrice: 1.50, mrp: 4.00, batchNo: 'SUN2024004', expireDate: '2027-12-31', hsnCode: '30049099', gstRate: 5, totalAmount: 900 },
      { medicineId: meds[6].id, qty: 350, supplierPrice: 2.00, mrp: 5.00, batchNo: 'SUN2024007', expireDate: '2027-08-31', hsnCode: '29349990', gstRate: 5, totalAmount: 700 },
      { medicineId: meds[9].id, qty: 800, supplierPrice: 3.50, mrp: 8.50, batchNo: 'MIC2024010', expireDate: '2027-10-31', hsnCode: '30049099', gstRate: 5, totalAmount: 2800 },
    ],
  });
  console.log('  ✅ Purchase 1 (Sun Pharma):', pur1?.invoiceNo);

  const pur2 = await post(token, '/purchases', {
    supplierId: s2.id,
    invoiceNo: 'CIP-INV-2024-001',
    purchaseDate: '2026-03-05',
    grandTotal: 4320,
    totalDiscount: 0,
    cgstAmount: 246,
    sgstAmount: 246,
    items: [
      { medicineId: meds[1].id, qty: 300, supplierPrice: 8.00, mrp: 18.00, batchNo: 'CIP2024002', expireDate: '2027-03-31', hsnCode: '29411010', gstRate: 12, totalAmount: 2400 },
      { medicineId: meds[4].id, qty: 250, supplierPrice: 5.00, mrp: 12.00, batchNo: 'CIP2024005', expireDate: '2027-06-30', hsnCode: '29339990', gstRate: 12, totalAmount: 1250 },
      { medicineId: meds[7].id, qty: 280, supplierPrice: 6.00, mrp: 15.00, batchNo: 'CIP2024008', expireDate: '2027-05-31', hsnCode: '29339990', gstRate: 12, totalAmount: 1680 },
    ],
  });
  console.log('  ✅ Purchase 2 (Cipla):', pur2?.invoiceNo);

  const pur3 = await post(token, '/purchases', {
    supplierId: s3.id,
    invoiceNo: 'MAN-INV-2024-001',
    purchaseDate: '2026-03-10',
    grandTotal: 5490,
    totalDiscount: 0,
    cgstAmount: 294,
    sgstAmount: 294,
    items: [
      { medicineId: meds[2].id, qty: 400, supplierPrice: 3.00, mrp: 8.00, batchNo: 'MAN2024003', expireDate: '2027-09-30', hsnCode: '30049011', gstRate: 5, totalAmount: 1200 },
      { medicineId: meds[5].id, qty: 200, supplierPrice: 12.00, mrp: 25.00, batchNo: 'MAN2024006', expireDate: '2027-04-30', hsnCode: '29419010', gstRate: 12, totalAmount: 2400 },
      { medicineId: meds[8].id, qty: 150, supplierPrice: 18.00, mrp: 40.00, batchNo: 'MAN2024009', expireDate: '2026-12-31', hsnCode: '29362290', gstRate: 12, totalAmount: 2700 },
    ],
  });
  console.log('  ✅ Purchase 3 (Mankind):', pur3?.invoiceNo);

  // ── SALES (5) ─────────────────────────────────────────────────────────────
  console.log('\n🧾 Creating sales...');

  const salesData = [
    {
      items: [
        { medicineId: meds[0].id, qty: 10, rate: 5.00, totalPrice: 50.00 },
        { medicineId: meds[3].id, qty: 5, rate: 3.50, totalPrice: 17.50 },
      ],
      totalAmount: 67.50, paidAmount: 67.50, paymentMode: 'CASH', payStatus: 'PAID',
    },
    {
      items: [
        { medicineId: meds[1].id, qty: 6, rate: 14.00, totalPrice: 84.00 },
        { medicineId: meds[4].id, qty: 10, rate: 10.00, totalPrice: 100.00 },
      ],
      totalAmount: 184.00, paidAmount: 184.00, paymentMode: 'UPI', payStatus: 'PAID',
    },
    {
      items: [
        { medicineId: meds[2].id, qty: 30, rate: 5.50, totalPrice: 165.00 },
        { medicineId: meds[6].id, qty: 10, rate: 4.00, totalPrice: 40.00 },
        { medicineId: meds[9].id, qty: 5, rate: 7.00, totalPrice: 35.00 },
      ],
      totalAmount: 240.00, paidAmount: 200.00, paymentMode: 'CASH', payStatus: 'PARTIAL',
    },
    {
      items: [
        { medicineId: meds[7].id, qty: 15, rate: 12.00, totalPrice: 180.00 },
        { medicineId: meds[5].id, qty: 3, rate: 22.00, totalPrice: 66.00 },
      ],
      totalAmount: 246.00, paidAmount: 246.00, paymentMode: 'CARD', payStatus: 'PAID',
    },
    {
      items: [
        { medicineId: meds[8].id, qty: 4, rate: 35.00, totalPrice: 140.00 },
        { medicineId: meds[0].id, qty: 20, rate: 5.00, totalPrice: 100.00 },
        { medicineId: meds[4].id, qty: 10, rate: 10.00, totalPrice: 100.00 },
      ],
      totalAmount: 340.00, paidAmount: 340.00, paymentMode: 'UPI', payStatus: 'PAID',
    },
  ];

  for (const s of salesData) {
    const sale = await post(token, '/sales', {
      ...s,
      totalDiscount: 0,
      taxableAmount: s.totalAmount,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
    });
    if (sale) console.log('  ✅ Sale', sale.invoiceNo, '₹' + sale.totalAmount, sale.payStatus);
  }

  console.log('\n✅ Demo data seeded successfully!');
  console.log(`   Suppliers: 3 | Medicines: ${meds.length} | Purchases: 3 | Sales: 5`);
}

run().catch(console.error);

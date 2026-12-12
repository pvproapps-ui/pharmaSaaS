import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partsFromGenericName, mapForm, productLabel } from '../../src/utils/nationalDrugs';

test('generic names from the national drug codes → salts and strengths', () => {
  assert.deepEqual(partsFromGenericName('Amoxicillin 500 mg and clavulanic acid (as clavulanate potassium) 125 mg oral tablet'), [{ name: 'Amoxicillin', strength: '500mg' }, { name: 'clavulanic acid', strength: '125mg' }]);
  assert.deepEqual(partsFromGenericName('Amoxicillin 200 mg and clavulanic acid 28.5 mg dispersible oral tablet'), [{ name: 'Amoxicillin', strength: '200mg' }, { name: 'clavulanic acid', strength: '28.5mg' }]);
  assert.deepEqual(partsFromGenericName('Pantoprazole (as pantoprazole sodium) 40 mg gastro-resistant oral tablet'), [{ name: 'Pantoprazole', strength: '40mg' }]);
  assert.deepEqual(partsFromGenericName('Acetaminophen 1 g oral tablet'), [{ name: 'Acetaminophen', strength: '1g' }]);
});

test('dose forms and counter labels', () => {
  assert.equal(mapForm('Oral tablet'), 'Tablet');
  assert.equal(mapForm('Powder for solution for injection'), 'Injection');
  assert.equal(mapForm('Oral suspension'), 'Syrup');
  assert.equal(productLabel({ medicineName: 'Augmentin (amoxicillin and clavulanate potassium) 500 mg + 125 mg oral tablet', brandName: 'Augmentin' }), 'Augmentin 500mg + 125mg');
  assert.equal(productLabel({ medicineName: 'Dolo (acetaminophen) 650 mg oral tablet', brandName: 'Dolo' }), 'Dolo 650mg');
});

test('local national search file (exported from DISB): bill-style names find the right brands', async () => {
  const os = await import('os'); const fs = await import('fs'); const path = await import('path');
  const { searchNational } = await import('../../src/utils/nationalDrugs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nat-')), 'medicines.tsv');
  fs.writeFileSync(file, [
    'medicineSctid\tmedicineName\tbrand.brandName\tmanufacturer.manufacturerName\tgeneric.sctid\tgeneric.genericName\tlastUpdatedon',
    '1047191000189103\tGlyciphage SR (metformin hydrochloride) 500 mg prolonged-release oral tablet\tGlyciphage SR\tFranco-indian Pharmaceuticals Private Limited\t111\tMetformin hydrochloride 500 mg prolonged-release oral tablet\t2025-01-01',
    '1047201000189101\tGlyciphage SR (metformin hydrochloride) 1 g prolonged-release oral tablet\tGlyciphage SR\tFranco-indian Pharmaceuticals Private Limited\t112\tMetformin hydrochloride 1 g prolonged-release oral tablet\t2025-01-01',
    '1332461000189101\tBandy plus (albendazole and ivermectin) 400 mg + 12 mg oral tablet\tBandy plus\tMankind Pharma Limited\t113\tAlbendazole 400 mg and ivermectin 12 mg oral tablet\t2025-01-01',
    '1332471000189102\tBandy-Plus (albendazole and ivermectin) 200 mg/5 ml + 1.5 mg/5 ml oral suspension\tBandy-Plus\tMankind Pharma Limited\t114\tAlbendazole 40 mg/1 ml oral suspension\t2025-01-01',
    '465651000189106\tFepanil (paracetamol) 120 mg/5 ml oral suspension\tFepanil\tVeritaz Healthcare Limited\t115\tParacetamol 24 mg/1 ml oral suspension\t2025-01-01',
    '906061000189108\tFepanil (paracetamol) 500 mg oral tablet\tFepanil\tVeritaz Healthcare Limited\t116\tParacetamol 500 mg oral tablet\t2025-01-01',
  ].join('\n'));
  const prev = process.env.NATIONAL_INDEX_FILE;
  process.env.NATIONAL_INDEX_FILE = file;
  try {
    const names = async (q: string) => (await searchNational(q)).results.map((r) => r.medicineSctid);
    assert.deepEqual(await names('GLYCIPHAGE SR 1GM TAB'), ['1047201000189101']);
    assert.deepEqual(await names('BANDY PLUS 12 TAB'), ['1332461000189101']);
    assert.deepEqual(await names('BANDY PLUS SUSP'), ['1332471000189102']);
    assert.deepEqual(await names('FEPANIL 500MG TAB'), ['906061000189108']);
    assert.deepEqual(await names('fepanil syp'), ['465651000189106']);
    assert.equal((await searchNational('glyciph')).total, 2);
    assert.equal((await searchNational('franco')).total, 2, 'manufacturer words match');
    const hit = (await searchNational('bandy plus 12')).results[0];
    assert.equal(hit.brandName, 'Bandy plus'); assert.equal(hit.genericSctid, '113'); assert.equal(hit.manufacturer, 'Mankind Pharma Limited');
    assert.deepEqual(await names('zz'), [], 'under 3 letters: no search');
  } finally {
    if (prev === undefined) delete process.env.NATIONAL_INDEX_FILE; else process.env.NATIONAL_INDEX_FILE = prev;
  }
});

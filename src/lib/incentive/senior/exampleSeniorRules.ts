/**
 * A FICTIONAL rule set for the senior-structure calculator: the same SHAPE as the real one (which lives only in the
 * database, loaded by a private file), every figure invented. For tests and demos. It is not the owner's scheme;
 * never "correct" it towards the real one, and never copy a real figure into it.
 */
export const EXAMPLE_SENIOR_RULES = {
  bands: [
    { label: 'W', from: 0 },
    { label: 'X', from: 600000 },
    { label: 'Y', from: 1300000 },
    { label: 'Z', from: 2100000 },
  ],
  years: [
    { id: 1, label: 'Year 1', oldTarget: 300000, caps: [3000, 4100, 5200, 6300] },
    { id: 2, label: 'Year 2 or later', oldTarget: 450000, caps: [3500, 4600, 5700, 6800] },
  ],
  orderTypes: [
    { id: 'alpha_new', label: 'Alpha new', oldRateBp: 90 },
    { id: 'alpha_repeat', label: 'Alpha repeat', oldRateBp: 45 },
    { id: 'beta', label: 'Beta', oldRateBp: 70 },
  ],
  newScheme: { target: 550000, flatBp: 80, stepBp: 130, stepAbove: 1100000 },
  team: { rateBp: 30, juniorMin: 400000, capPerOrder: 2000 },
  pay: { oldFixed: 21000, newGross: 26000, deduction: 1500 },
  start: {
    yearId: 1,
    orders: [{ typeId: 'alpha_new', lakh: 4 }, { typeId: 'alpha_repeat', lakh: 5 }, { typeId: 'beta', lakh: 6 }],
    juniors: [{ name: 'Junior 1', orders: [4.5] }, { name: 'Junior 2', orders: [3.99999] }],
    teamOn: true,
  },
  samples: [
    { label: 'A small month', orders: [{ typeId: 'beta', lakh: 2 }] },
    { label: 'A mixed month', orders: [{ typeId: 'alpha_new', lakh: 4 }, { typeId: 'alpha_repeat', lakh: 5 }, { typeId: 'beta', lakh: 6 }] },
  ],
}

/** A FICTIONAL structure page for the same fictional rule set: one person's year, the settings that differ, and worked months. */
export const EXAMPLE_STRUCTURE = {
  yearId: 1,
  overrides: { newTarget: 650000 },
  compareToday: true,
  months: [
    { label: 'Month one', orders: [{ typeId: 'beta', lakh: 4 }, { typeId: 'alpha_repeat', lakh: 4 }], juniors: [{ name: 'Junior A', orders: [4.5] }, { name: 'Junior B', orders: [3] }] },
    { label: 'Month two', orders: [{ typeId: 'alpha_new', lakh: 6 }, { typeId: 'beta', lakh: 7 }, { typeId: 'alpha_repeat', lakh: 3, converted: true }], juniors: [{ name: 'Junior A', orders: [5] }] },
    { label: 'Month three', orders: [{ typeId: 'alpha_new', lakh: 8 }, { typeId: 'alpha_new', lakh: 20 }], juniors: [{ name: 'Junior A', orders: [10, 22] }] },
  ],
}

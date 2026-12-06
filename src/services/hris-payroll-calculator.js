const roundRupiah = (amount) => Math.round(amount);
const applyRate = (amount, rate) => roundRupiah(amount * Number(rate));

export function calculateAnnualPph21(taxableIncome, taxStatus, rules) {
  const ptkp = Number(rules.pph21PtkpByStatus[taxStatus]);
  if (!Number.isFinite(ptkp)) throw new Error(`Missing PTKP configuration for ${taxStatus}`);

  let remaining = Math.max(0, Math.floor((taxableIncome - ptkp) / 1000) * 1000);
  let previousLimit = 0;
  let tax = 0;
  for (const bracket of rules.pph21Brackets) {
    const upperLimit = bracket.upTo == null ? Number.POSITIVE_INFINITY : Number(bracket.upTo);
    const taxableInBracket = Math.max(0, Math.min(remaining, upperLimit - previousLimit));
    tax += taxableInBracket * Number(bracket.rate);
    remaining -= taxableInBracket;
    previousLimit = upperLimit;
    if (remaining <= 0) break;
  }
  if (remaining > 0) throw new Error('PPh 21 tax brackets do not cover the taxable income');
  return roundRupiah(tax);
}

export function calculatePayrollLine({
  employee,
  overtimeHours = 0,
  overtimeMultiplier = 1.5,
  absentDays = 0,
  scheduledDays = 0,
  components = [],
  payrollMonth,
  yearToDateTaxableIncome = 0,
  yearToDatePph21 = 0,
  rules
}) {
  const baseSalary = Number(employee.monthlyBaseSalary);
  const fixedAllowance = Number(employee.monthlyFixedAllowance);
  const earnings = components.filter((item) => item.componentType === 'earning');
  const deductions = components.filter((item) => item.componentType === 'deduction');
  const additionalEarnings = earnings.reduce((sum, item) => sum + Number(item.amount), 0);
  const additionalDeductions = deductions.reduce((sum, item) => sum + Number(item.amount), 0);
  const taxableAdditionalEarnings = earnings
    .filter((item) => item.taxable)
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const additionalBpjsBase = earnings
    .filter((item) => item.includedInBpjsBase)
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const bpjsWage = baseSalary + fixedAllowance + additionalBpjsBase;
  const overtimePay = roundRupiah(baseSalary / 173 * Number(overtimeHours) * Number(overtimeMultiplier));
  const unpaidAbsenceDeduction = scheduledDays
    ? roundRupiah(baseSalary / scheduledDays * absentDays)
    : 0;
  const grossPay = Math.max(0, baseSalary + fixedAllowance + overtimePay + additionalEarnings - unpaidAbsenceDeduction);
  const taxableGross = Math.max(
    0,
    baseSalary + fixedAllowance + overtimePay + taxableAdditionalEarnings - unpaidAbsenceDeduction
  );

  const healthBase = Math.min(bpjsWage, Number(rules.bpjsHealthWageCap));
  const jpBase = Math.min(bpjsWage, Number(rules.bpjsJpWageCap));
  const bpjsHealthEmployee = employee.bpjsHealthMember
    ? applyRate(healthBase, rules.bpjsHealthEmployeeRate)
    : 0;
  const bpjsJhtEmployee = employee.bpjsEmploymentMember
    ? applyRate(bpjsWage, rules.bpjsJhtEmployeeRate)
    : 0;
  const bpjsJpEmployee = employee.bpjsEmploymentMember
    ? applyRate(jpBase, rules.bpjsJpEmployeeRate)
    : 0;
  const bpjsEmployerTotal = employee.bpjsHealthMember
    ? applyRate(healthBase, rules.bpjsHealthEmployerRate) +
      (employee.bpjsEmploymentMember
        ? applyRate(bpjsWage, rules.bpjsJhtEmployerRate) +
          applyRate(jpBase, rules.bpjsJpEmployerRate) +
          applyRate(bpjsWage, rules.bpjsJkkEmployerRate) +
          applyRate(bpjsWage, rules.bpjsJkmEmployerRate)
        : 0)
    : employee.bpjsEmploymentMember
      ? applyRate(bpjsWage, rules.bpjsJhtEmployerRate) +
        applyRate(jpBase, rules.bpjsJpEmployerRate) +
        applyRate(bpjsWage, rules.bpjsJkkEmployerRate) +
        applyRate(bpjsWage, rules.bpjsJkmEmployerRate)
      : 0;

  const monthlyTaxableIncome = Math.max(
    0,
    taxableGross - bpjsJhtEmployee - bpjsJpEmployee -
      Math.min(Math.round(taxableGross * 0.05), 500000)
  );
  const monthNumber = Number(payrollMonth.slice(5, 7));
  const pph21 = monthNumber === 12
    ? Math.max(0, calculateAnnualPph21(
        yearToDateTaxableIncome + monthlyTaxableIncome,
        employee.taxStatus,
        rules
      ) - yearToDatePph21)
    : Math.round(calculateAnnualPph21(monthlyTaxableIncome * 12, employee.taxStatus, rules) / 12);

  const totalEmployeeDeductions = unpaidAbsenceDeduction + pph21 +
    bpjsHealthEmployee + bpjsJhtEmployee + bpjsJpEmployee + additionalDeductions;
  return {
    baseSalary,
    fixedAllowance,
    overtimePay,
    unpaidAbsenceDeduction,
    pph21,
    bpjsHealthEmployee,
    bpjsJhtEmployee,
    bpjsJpEmployee,
    otherDeduction: additionalDeductions,
    bpjsEmployerTotal,
    grossPay: baseSalary + fixedAllowance + overtimePay + additionalEarnings,
    netPay: Math.max(0, baseSalary + fixedAllowance + overtimePay + additionalEarnings - totalEmployeeDeductions),
    taxableMonthlyIncome: monthlyTaxableIncome,
    payrollComponents: components.map((item) => ({
      id: item.id,
      name: item.name,
      componentType: item.componentType,
      amount: Number(item.amount),
      taxable: Boolean(item.taxable),
      includedInBpjsBase: Boolean(item.includedInBpjsBase)
    }))
  };
}

// South African ID numbers: YYMMDD SSSS C A Z — birth date, gender sequence, citizenship,
// legacy race digit, Luhn check digit. Structural validity lives here in the domain because
// several slots and the fake eNaTIS registry key off it; presentation does not.

const THIRTY_DAY_MONTHS: readonly number[] = [4, 6, 9, 11];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(month: number, year: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return THIRTY_DAY_MONTHS.includes(month) ? 30 : 31;
}

function digitAt(value: string, index: number): number {
  const code = value.charCodeAt(index);
  return code - 48;
}

// The two-digit year is century-ambiguous, so a birth date is structurally valid if it is a
// real calendar date in either candidate century (only Feb 29 ever differs).
function hasValidBirthDate(id: string): boolean {
  const month = digitAt(id, 2) * 10 + digitAt(id, 3);
  const day = digitAt(id, 4) * 10 + digitAt(id, 5);
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const yy = digitAt(id, 0) * 10 + digitAt(id, 1);
  return day <= Math.max(daysInMonth(month, 1900 + yy), daysInMonth(month, 2000 + yy));
}

function luhnHolds(id: string): boolean {
  let sum = 0;
  for (let index = id.length - 1; index >= 0; index -= 1) {
    const positionFromRight = id.length - 1 - index;
    const digit = digitAt(id, index);
    const contribution = positionFromRight % 2 === 1 ? digit * 2 : digit;
    sum += contribution > 9 ? contribution - 9 : contribution;
  }
  return sum % 10 === 0;
}

export function isValidSaIdNumber(value: string): boolean {
  if (!/^\d{13}$/.test(value)) {
    return false;
  }
  return hasValidBirthDate(value) && luhnHolds(value);
}

export interface SaIdDetails {
  readonly dateOfBirth: string;
  readonly gender: 'female' | 'male';
  readonly citizen: boolean;
}

// Century resolution picks the 2000s when that birth date is not in the future relative to
// `today`, else the 1900s. A 121-year-old is misread as 21 under this rule; for a quoting
// engine that is the standard, documented tradeoff.
export function parseSaIdNumber(value: string, today: string): SaIdDetails {
  if (!isValidSaIdNumber(value)) {
    throw new Error(`not a valid South African ID number: ${value}`);
  }
  const yy = value.slice(0, 2);
  const month = value.slice(2, 4);
  const day = value.slice(4, 6);
  const candidate = `20${yy}-${month}-${day}`;
  const dateOfBirth = candidate <= today ? candidate : `19${yy}-${month}-${day}`;
  const sequence = Number(value.slice(6, 10));
  return {
    dateOfBirth,
    gender: sequence >= 5000 ? 'male' : 'female',
    citizen: digitAt(value, 10) === 0,
  };
}

export function ageAt(dateOfBirth: string, today: string): number {
  const birthYear = Number(dateOfBirth.slice(0, 4));
  const todayYear = Number(today.slice(0, 4));
  const hadBirthdayThisYear = today.slice(5) >= dateOfBirth.slice(5);
  return todayYear - birthYear - (hadBirthdayThisYear ? 0 : 1);
}

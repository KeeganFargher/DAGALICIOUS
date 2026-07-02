// Builds structurally valid South African ID numbers for fixtures: birth date + gender
// sequence + citizenship digit + legacy digit, with the Luhn check digit computed so tests
// never hard-code magic numbers that silently stop being valid.
export function makeSaIdNumber(birthYYMMDD: string, sequence: number, citizen: boolean): string {
  if (!/^\d{6}$/.test(birthYYMMDD)) {
    throw new Error(`birth date must be YYMMDD, got ${birthYYMMDD}`);
  }
  if (sequence < 0 || sequence > 9999) {
    throw new Error(`sequence must be 0-9999, got ${String(sequence)}`);
  }
  const prefix = `${birthYYMMDD}${String(sequence).padStart(4, '0')}${citizen ? '0' : '1'}8`;
  let sum = 0;
  for (let index = 0; index < prefix.length; index += 1) {
    const positionFromRight = prefix.length - index;
    const digit = prefix.charCodeAt(index) - 48;
    const contribution = positionFromRight % 2 === 1 ? digit * 2 : digit;
    sum += contribution > 9 ? contribution - 9 : contribution;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${prefix}${String(check)}`;
}

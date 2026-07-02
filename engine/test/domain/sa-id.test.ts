import { describe, expect, it } from 'vitest';
import { ageAt, isValidSaIdNumber, parseSaIdNumber } from '../../src/domain/index.js';
import { makeSaIdNumber } from '../helpers/sa-id.js';

describe('SA ID number validation', () => {
  it('accepts generated valid ids', () => {
    expect(isValidSaIdNumber(makeSaIdNumber('900101', 5009, true))).toBe(true);
    expect(isValidSaIdNumber(makeSaIdNumber('051231', 84, false))).toBe(true);
    expect(isValidSaIdNumber(makeSaIdNumber('000229', 4999, true))).toBe(true);
  });

  it('rejects a tampered check digit', () => {
    const id = makeSaIdNumber('900101', 5009, true);
    const lastDigit = Number(id.slice(12));
    const tampered = `${id.slice(0, 12)}${String((lastDigit + 1) % 10)}`;
    expect(isValidSaIdNumber(tampered)).toBe(false);
  });

  it('rejects structural garbage', () => {
    expect(isValidSaIdNumber('123')).toBe(false);
    expect(isValidSaIdNumber('abcdefghijklm')).toBe(false);
    expect(isValidSaIdNumber('9013015009087')).toBe(false); // month 13
    expect(isValidSaIdNumber('9002305009087')).toBe(false); // 30 February
  });

  it('parses date of birth, gender and citizenship', () => {
    const details = parseSaIdNumber(makeSaIdNumber('900101', 5009, true), '2026-07-02');
    expect(details).toEqual({ dateOfBirth: '1990-01-01', gender: 'male', citizen: true });

    const younger = parseSaIdNumber(makeSaIdNumber('051231', 84, false), '2026-07-02');
    expect(younger).toEqual({ dateOfBirth: '2005-12-31', gender: 'female', citizen: false });
  });

  it('throws on invalid input instead of guessing', () => {
    expect(() => parseSaIdNumber('0000000000000', '2026-07-02')).toThrowError(
      /not a valid South African ID number/,
    );
  });

  it('computes age with birthday-aware arithmetic', () => {
    expect(ageAt('1990-01-01', '2026-07-02')).toBe(36);
    expect(ageAt('1990-07-02', '2026-07-02')).toBe(36);
    expect(ageAt('1990-07-03', '2026-07-02')).toBe(35);
  });
});

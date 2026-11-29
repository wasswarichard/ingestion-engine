import {
  cents,
  convertToEur,
  parseGermanAmount,
  parsePercentage,
  parsePointAmount,
  parseRate,
  shareOf,
  vatOn,
  type RateE4,
} from './money.js';

const rate = (value: number) => value as RateE4;

describe('cents', () => {
  it.each([[0], [1], [-1], [941630], [Number.MAX_SAFE_INTEGER]])(
    'accepts the whole number %i',
    (value) => {
      expect(cents(value)).toBe(value);
    },
  );

  it.each([
    [0.5],
    [9416.3],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [Number.MAX_SAFE_INTEGER + 1],
  ])('refuses %s, which is not an exact whole number', (value) => {
    expect(() => cents(value)).toThrow(RangeError);
  });

  it('says which value was refused', () => {
    expect(() => cents(0.5)).toThrow('not a whole number of cents: 0.5');
  });
});

describe('parseGermanAmount', () => {
  it.each([
    ['7.912,86', 791286],
    ['9.416,30', 941630],
    ['912,86', 91286],
    ['0,00', 0],
    ['0,01', 1],
    ['95,65', 9565],
    ['-1.693,69', -169369],
    ['-365,58', -36558],
    ['1.234.567,89', 123456789],
    ['1234567,89', 123456789],
    ['  7.912,86  ', 791286],
    ['9.999.999.999.999,99', 999999999999999],
    // The amounts floating point gets wrong: 0.1 + 0.2, and 1.15 * 100.
    ['0,10', 10],
    ['0,20', 20],
    ['1,15', 115],
    ['4,35', 435],
  ])('reads %s as %i cents', (text, expected) => {
    expect(parseGermanAmount(text)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['7.912,8', 'not_an_amount'],
    ['7.912,860', 'not_an_amount'],
    ['7.912', 'not_an_amount'],
    ['7912', 'not_an_amount'],
    ['7912.86', 'not_an_amount'],
    ['7,912.86', 'not_an_amount'],
    ['7.91,86', 'not_an_amount'],
    ['79.12,86', 'not_an_amount'],
    ['.912,86', 'not_an_amount'],
    ['7..912,86', 'not_an_amount'],
    ['+7,00', 'not_an_amount'],
    ['--7,00', 'not_an_amount'],
    ['7,00-', 'not_an_amount'],
    ['7,00 EUR', 'not_an_amount'],
    ['abc', 'not_an_amount'],
    ['1e3,00', 'not_an_amount'],
    ['n/a', 'not_an_amount'],
    ['99.999.999.999.999,99', 'amount_too_large'],
    ['12345678901234,00', 'amount_too_large'],
  ])('refuses %s as %s', (text, reason) => {
    expect(parseGermanAmount(text)).toEqual({ ok: false, reason });
  });
});

describe('parsePointAmount', () => {
  it.each([
    ['4735.55', 473555],
    ['17292.40', 1729240],
    ['-5935.28', -593528],
    ['-10.74', -1074],
    ['0.00', 0],
    ['0.01', 1],
    ['606.58', 60658],
    [' 606.58 ', 60658],
    ['9999999999999.99', 999999999999999],
  ])('reads %s as %i cents', (text, expected) => {
    expect(parsePointAmount(text)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'empty'],
    [' ', 'empty'],
    ['4735.5', 'not_an_amount'],
    ['4735.555', 'not_an_amount'],
    ['4735', 'not_an_amount'],
    ['4735,55', 'not_an_amount'],
    ['4,735.55', 'not_an_amount'],
    ['.55', 'not_an_amount'],
    ['+1.00', 'not_an_amount'],
    ['1.00-', 'not_an_amount'],
    ['1e3.00', 'not_an_amount'],
    ['abc', 'not_an_amount'],
    ['12345678901234.00', 'amount_too_large'],
  ])('refuses %s as %s', (text, reason) => {
    expect(parsePointAmount(text)).toEqual({ ok: false, reason });
  });
});

describe('parseRate', () => {
  it.each([
    ['1.0889', 10889],
    ['1.0820', 10820],
    ['1.1522', 11522],
    ['1.09', 10900],
    ['1.1', 11000],
    ['1', 10000],
    ['0.9', 9000],
    ['0.0001', 1],
    ['150.25', 1502500],
    [' 1.0889 ', 10889],
  ])('reads %s as %i ten-thousandths', (text, expected) => {
    expect(parseRate(text)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'empty'],
    ['  ', 'empty'],
    ['1.08891', 'not_a_rate'],
    ['1,0889', 'not_a_rate'],
    ['-1.0889', 'not_a_rate'],
    ['1.', 'not_a_rate'],
    ['.5', 'not_a_rate'],
    ['abc', 'not_a_rate'],
    ['1234567.0', 'not_a_rate'],
    ['0', 'rate_not_positive'],
    ['0.0', 'rate_not_positive'],
    ['0.0000', 'rate_not_positive'],
  ])('refuses %s as %s', (text, reason) => {
    expect(parseRate(text)).toEqual({ ok: false, reason });
  });
});

describe('parsePercentage', () => {
  it.each([
    ['19', 19],
    ['7', 7],
    ['0', 0],
    ['100', 100],
    [' 19 ', 19],
  ])('reads %s as %i', (text, expected) => {
    expect(parsePercentage(text)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'empty'],
    [' ', 'empty'],
    ['19%', 'not_a_percentage'],
    ['19,0', 'not_a_percentage'],
    ['19.0', 'not_a_percentage'],
    ['-7', 'not_a_percentage'],
    ['101', 'not_a_percentage'],
    ['1000', 'not_a_percentage'],
    ['abc', 'not_a_percentage'],
  ])('refuses %s as %s', (text, reason) => {
    expect(parsePercentage(text)).toEqual({ ok: false, reason });
  });
});

describe('convertToEur', () => {
  // Expected values worked out by hand: amount / rate, to the nearest cent.
  it.each([
    // 100.00 USD at 1.0000 is 100.00 EUR.
    [10000, 10000, 10000],
    // 108.89 USD at 1.0889 is exactly 100.00 EUR.
    [10889, 10889, 10000],
    // 100.00 USD at 1.0889 is 91.8358..., down to 91.84.
    [10000, 10889, 9184],
    // 6590.66 USD at 1.0947 is 6020.5170..., to 6020.52.
    [659066, 10947, 602052],
    // 0.01 USD at 1.0889 is 0.0091..., to 0.01.
    [1, 10889, 1],
    // 0.01 USD at 2.0000 is exactly half a cent: a half goes up.
    [1, 20000, 1],
    // 0.03 USD at 2.0000 is 1.5 cents: up to 2.
    [3, 20000, 2],
    // 0.01 USD at 2.0001 is just under half a cent: down to 0.
    [1, 20001, 0],
    // 0.01 USD at 3.0000 is a third of a cent: down to 0.
    [1, 30000, 0],
    [0, 10889, 0],
  ])('%i cents at rate %i is %i EUR cents', (amount, rateE4, expected) => {
    expect(convertToEur(cents(amount), rate(rateE4))).toBe(expected);
  });

  it.each([
    [10000, 10889],
    [659066, 10947],
    [1, 20000],
    [3, 20000],
    [1, 20001],
  ])('mirrors a credit note: -%i at rate %i', (amount, rateE4) => {
    const invoice = convertToEur(cents(amount), rate(rateE4));
    const creditNote = convertToEur(cents(-amount), rate(rateE4));

    expect(creditNote + invoice).toBe(0);
  });

  it('stays exact where a floating point product would not be', () => {
    // 9,000,000,000,000.00 times 10,000 has 19 digits; a JavaScript number
    // holds about 16. At rate 1.0000 the amount must come back unchanged.
    const large = cents(900_000_000_000_000);

    expect(convertToEur(large, rate(10000))).toBe(900_000_000_000_000);
  });

  it('never returns a fraction of a cent', () => {
    for (let amount = 1; amount <= 500; amount += 7) {
      expect(Number.isInteger(convertToEur(cents(amount), rate(10889)))).toBe(
        true,
      );
    }
  });
});

describe('vatOn', () => {
  // Expected values worked out by hand: net times rate / 100, to the cent.
  it.each([
    [100000, 19, 19000],
    [100000, 7, 7000],
    [100000, 0, 0],
    // 19 percent of 33.35 is 6.3365: up to 6.34.
    [3335, 19, 634],
    // 19 percent of 0.01 is 0.0019: down to 0.
    [1, 19, 0],
    // 7 percent of 0.50 is 0.035, exactly half a cent: away from zero.
    [50, 7, 4],
    // 19 percent of 0.50 is 0.095: up to 0.10.
    [50, 19, 10],
    [791286, 19, 150344],
    [0, 19, 0],
  ])('%i cents at %i percent is %i cents', (net, rate, expected) => {
    expect(vatOn(cents(net), rate)).toBe(expected);
  });

  it.each([
    [3335, 19],
    [50, 7],
    [791286, 19],
  ])('mirrors a credit note: -%i at %i percent', (net, rate) => {
    expect(vatOn(cents(-net), rate) + vatOn(cents(net), rate)).toBe(0);
  });
});

describe('shareOf', () => {
  it.each([
    // Half of 1,000.00; a third of 100.00; a half cent, away from zero.
    [100000, 54000, 108000, 50000],
    [10000, 1, 3, 3333],
    [1, 1, 2, 1],
    [100000, 108000, 108000, 100000],
  ])('of %i, %i of %i is %i', (amount, part, whole, expected) => {
    expect(shareOf(cents(amount), cents(part), cents(whole))).toBe(expected);
  });
});

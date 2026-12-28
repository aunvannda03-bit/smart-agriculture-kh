/** Cambodian mobile number → E.164 (+855…), or null. Same rules as the server's normalizeCambodianPhone. */
export function normalizeCambodianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let nsn: string;
  if (/^\+855\d+$/.test(digits)) nsn = digits.slice(4);
  else if (/^00855\d+$/.test(digits)) nsn = digits.slice(5);
  else if (/^855\d+$/.test(digits)) nsn = digits.slice(3);
  else if (/^0\d+$/.test(digits)) nsn = digits.slice(1);
  else return null;
  if (nsn.startsWith('0')) nsn = nsn.slice(1);
  if (!/^[1-9]\d{7,8}$/.test(nsn)) return null;
  return `+855${nsn}`;
}

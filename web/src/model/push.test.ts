import { expect, it } from 'vitest';
import { pushSupport } from './push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

it('an iPhone and an iPad need the home screen first, others can or cannot', () => {
  const device = { userAgent: MAC, touchPoints: 0, standalone: false, api: false };
  expect(pushSupport({ ...device, api: true })).toBe('yes');
  expect(pushSupport(device)).toBe('no');
  expect(pushSupport({ ...device, userAgent: IPHONE, touchPoints: 5 })).toBe('ios');
  expect(pushSupport({ ...device, touchPoints: 5 })).toBe('ios');
  // An old system: the home screen would not help.
  expect(pushSupport({ ...device, userAgent: IPHONE, touchPoints: 5, standalone: true })).toBe('no');
  expect(pushSupport({ ...device, userAgent: IPHONE, touchPoints: 5, standalone: true, api: true })).toBe('yes');
});

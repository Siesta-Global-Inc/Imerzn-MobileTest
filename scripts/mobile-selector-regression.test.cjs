// node --require tsx/cjs --test scripts/mobile-selector-regression.test.cjs
// No Appium session, credentials, API traffic or booking actions.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { MobileTravelerBookingsPage } = require('../pages/traveler/mobile-traveler-bookings-page.ts');
const { MobileBookingSheet } = require('../pages/traveler/mobile-booking-sheet.ts');
const { MobilePaymentDialog } = require('../pages/traveler/mobile-payment-dialog.ts');

afterEach(() => { delete global.browser; });

function paymentScreen(positions, success) {
  const calls = { swipes: 0, submissions: 0 };
  const pointer = {
    move() { return this; }, down() { return this; }, up() { return this; }, pause() { return this; },
    perform: async () => { calls.swipes++; },
  };
  global.browser = {
    getWindowSize: async () => ({ width: 1080, height: 2400 }),
    action: () => pointer,
    pause: async () => {},
    waitUntil: async condition => {
      if (!await condition()) throw new Error('no payment confirmation');
    },
    $(selector) {
      if (selector.includes('content-desc="Pay"')) {
        const y = positions[Math.min(calls.swipes, positions.length - 1)];
        return {
          isDisplayed: async () => true, getLocation: async () => ({ y }),
          click: async () => { calls.submissions++; },
        };
      }
      return { isDisplayed: async () => selector === '~Payment Successful' && success };
    },
  };
  return calls;
}

test('a partially exposed Pay control must move above the bottom strip before a single click', async () => {
  const calls = paymentScreen([2200, 1620], true);
  await new MobilePaymentDialog().payAndVerify();
  assert.deepEqual(calls, { swipes: 1, submissions: 1 });
});

test('an inaccessible Pay control fails closed after bounded scroll attempts', async () => {
  const calls = paymentScreen([2200], false);
  await assert.rejects(new MobilePaymentDialog().payAndVerify(), /not submitted/);
  assert.deepEqual(calls, { swipes: 5, submissions: 0 });
});

test('a missing payment confirmation still fails without a second submission', async () => {
  const calls = paymentScreen([1630], false);
  await assert.rejects(new MobilePaymentDialog().payAndVerify(), /no payment confirmation/);
  assert.deepEqual(calls, { swipes: 0, submissions: 1 });
});

function bookingList(y, visible, reveal) {
  const events = [];
  global.browser = {
    getWindowSize: async () => ({ width: 1080, height: 2400 }),
    execute: async (gesture, options) => {
      assert.equal(gesture, 'mobile: scrollGesture');
      assert.equal(options.direction, 'down');
      events.push('scroll');
      visible = reveal;
    },
    $(selector) {
      assert.ok(selector.includes('\nBooking ID: 123\n'), 'always scope to the exact booking');
      const before = visible;
      return {
        waitForDisplayed: async () => {},
        getLocation: async () => ({ y }),
        $(child) {
          assert.equal(child, './/*[@content-desc="Cancel Trip"]');
          return {
            isDisplayed: async () => before,
            waitForDisplayed: async () => {
              if (!before) throw new Error('action unavailable');
              events.push('visible');
            },
          };
        },
      };
    },
  };
  return events;
}

test('a bottom card is re-resolved after an in-list scroll', async () => {
  const events = bookingList(1760, false, true);
  await new MobileTravelerBookingsPage().revealCancelTrip('123');
  assert.deepEqual(events, ['scroll', 'visible']);
});

test('already visible actions require no scrolling', async () => {
  const events = bookingList(1700, true, true);
  await new MobileTravelerBookingsPage().revealCancelTrip('123');
  assert.deepEqual(events, []);
});

test('a genuinely missing button fails without clicking other cards', async () => {
  for (const y of [500, 1760]) {
    const events = bookingList(y, false, false);
    await assert.rejects(new MobileTravelerBookingsPage().revealCancelTrip('123'), /action unavailable/);
    assert.deepEqual(events, y === 500 ? [] : ['scroll']);
  }
});

test('referral lookup submits the title and waits for the exact title line', async () => {
  const title = 'Example referral';
  const events = [];
  global.browser = {
    getPageSource: async () => '<button clickable="true" bounds="[510,100][610,180]"/>',
    execute: async (gesture, point) => {
      assert.equal(gesture, 'mobile: clickGesture');
      assert.deepEqual(point, { x: 560, y: 140 });
      events.push('search');
    },
    $(selector) {
      if (selector.includes('@hint')) return {
        elementId: 'search',
        waitForDisplayed: async () => {},
        getElementRect: async () => ({ x: 10, width: 500, y: 100, height: 80 }),
        click: async () => {},
        setValue: async value => events.push(value),
      };
      if (selector.includes('Book Experience')) return {
        waitForDisplayed: async () => events.push('details'),
      };
      assert.ok(selector.includes(title + '\n'));
      return { waitForDisplayed: async () => {}, click: async () => events.push('open') };
    },
  };
  await new MobileBookingSheet().searchAndOpenExperience(title);
  assert.deepEqual(events, [title, 'search', 'open', 'details']);
});

const { assert, assertNoPageErrors, openGame } = require('../lib.cjs');

// December's holiday surprise: presents in the river and waving snowmen. The calendar decides
// when it shows, so the check switches it on by hand and tests the rest.
module.exports = {
  name: 'holiday',
  about: 'Holiday presents: hidden in summer, all 8 open (+2 stars each, storybook), snowmen wave, Start over wraps them again.',
  async run({ browser, baseUrl, note, track }) {
    const { page, errors } = await openGame(browser, baseUrl);
    track(page);
    await page.evaluate(() => window.__whiskers.startGame(0));
    const r = await page.evaluate(() => {
      const e = window.__whiskers;
      const h = e.holiday;
      e.pauseGame();
      // Summer (the checks' setting) never shows them, whatever the date.
      const summerHidden = !h.active && !h.presentGroup.visible && !h.snowmanGroup.visible;
      h.setActive(true);
      h.reset();
      const stars0 = e.counts.stars;
      const popups = [];
      e.callbacks.onTreasurePopup = (label) => popups.push(label);
      // Swim right past each present in turn, and stay while its lid pops open.
      for (const p of h.presents) {
        e.playerDistance = p.distance + 0.5;
        e.playerLateral = p.lateral + 1;
        for (let i = 0; i < 90; i++) e.updateHoliday(0.016);
      }
      const opened = h.presents.filter((p) => p.opened && p.toy.visible && p.lid.position.y > 1.6).length;
      // Snowmen: waving near Whiskers, resting far away.
      const s = h.snowmen[0];
      e.playerDistance = s.distance;
      e.updateHoliday(0.3);
      const waving = s.arm.rotation.z < -1;
      e.playerDistance = s.distance + 60;
      e.updateHoliday(0.016);
      const resting = Math.abs(s.arm.rotation.z + 0.9) < 0.01;
      const moments = e.getTrip().moments;
      const stars = e.counts.stars - stars0;
      // Start over: the presents are wrapped again.
      e.startGame(0);
      e.pauseGame();
      const rewrapped = h.found === 0 && h.presents.every((p) => !p.opened && !p.toy.visible);
      return { summerHidden, found: h.presents.length, opened, stars, popups, waving, resting, moments, rewrapped };
    });
    assert(r.summerHidden, 'presents or snowmen show in summer');
    assert(r.found === 8 && r.opened === 8, `opened ${r.opened} of ${r.found} presents`);
    assert(r.stars === 16, `presents gave ${r.stars} stars, expected 16`);
    assert(r.popups[0] === 'Present 1 of 8!' && r.popups[r.popups.length - 1] === 'All the presents!', `popups: ${r.popups.join(', ')}`);
    assert(r.waving && r.resting, `snowman waving ${r.waving}, resting ${r.resting}`);
    assert(r.moments.present === 8 && r.moments.presentsAll === 1, `storybook moments: ${JSON.stringify(r.moments)}`);
    assert(r.rewrapped, 'Start over did not wrap the presents again');
    note('8/8 presents opened, +16 stars, snowman waved, storybook counted them, Start over rewrapped');
    assertNoPageErrors(errors);
    await page.close();
  },
};

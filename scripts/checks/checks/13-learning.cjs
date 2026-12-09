const { assert, assertNoPageErrors, openGame } = require('../lib.cjs');

// Learning moments: shapes and adding (and the older kinds still take turns). The check starts
// each kind by hand instead of waiting about a minute for the timer.
module.exports = {
  name: 'learning',
  about: 'Learning moments: all 5 kinds take turns; shape bubbles and adding fish ask, check answers and give stars.',
  async run({ browser, baseUrl, note, track }) {
    const { page, errors } = await openGame(browser, baseUrl);
    track(page);
    await page.evaluate(() => window.__whiskers.startGame(0));
    const r = await page.evaluate(() => {
      const e = window.__whiskers;
      const L = e.learning;
      e.pauseGame();
      const prompts = [];
      const popups = [];
      e.callbacks.onLearningPrompt = (p) => p && prompts.push(p.text);
      e.callbacks.onTreasurePopup = (label) => popups.push(label);

      // The timer hands out every kind in turn.
      L.reset();
      const kinds = [];
      for (let i = 0; i < 5; i++) {
        L.timer = 0;
        L.update(0.016, e.playerDistance, 0, true, 'Skylar');
        const q = L.quest;
        kinds.push(q.kind === 'bubbles' ? q.mode : q.a > 0 ? 'add' : 'count');
        L.clear();
      }

      // Shapes: swim through the right one, then a wrong one.
      const swimShape = (pickRight) => {
        const ev = L.start('shape', e.playerDistance, 'Skylar');
        e.answerLearning('x'); // a tap on a bubble quest does nothing
        const q = L.quest;
        const right = q.bubbles[q.answer];
        const wrong = q.bubbles.find((b, i) => i !== q.answer);
        const target = pickRight ? right : wrong;
        const hasSprite = q.bubbles.every((b) => b.sprite);
        const results = L.update(0.016, q.dist + 0.1, target.lateral, false, 'Skylar').filter((x) => x.type === 'result');
        L.clear();
        return { prompt: ev.prompt.text, label: right.label, hasSprite, result: results[0] && { correct: results[0].correct, text: results[0].text } };
      };
      const shapeRight = swimShape(true);
      const shapeWrong = swimShape(false);

      // Adding: tap the right sum, then a wrong one. Right answers give 2 stars.
      const add = (pickRight) => {
        const stars0 = e.counts.stars;
        const ev = L.start('add', e.playerDistance, 'Skylar');
        e.handleLearning(ev);
        const q = L.quest;
        const colors = q.fish.map((f) => f.userData.mat.color.getHexString());
        const groups = new Set(colors).size;
        const pick = pickRight ? String(q.n) : ev.prompt.options.find((o) => o !== String(q.n));
        e.answerLearning(pick);
        e.answerLearning(pick); // a second tap is ignored
        const out = { prompt: ev.prompt.text, options: ev.prompt.options, a: q.a, n: q.n, groups, stars: e.counts.stars - stars0 };
        L.clear();
        return out;
      };
      const addRight = add(true);
      const addWrong = add(false);
      return { kinds, shapeRight, shapeWrong, addRight, addWrong, popups };
    });

    assert(r.kinds.join(',') === 'color,shape,count,letter,add', `kinds in turn: ${r.kinds.join(',')}`);
    const shapes = ['circle', 'square', 'triangle', 'star', 'heart'];
    assert(shapes.includes(r.shapeRight.label) && r.shapeRight.prompt.includes(r.shapeRight.label.toUpperCase()), `shape prompt: ${r.shapeRight.prompt}`);
    assert(r.shapeRight.hasSprite, 'shape bubbles have no shape picture inside');
    assert(r.shapeRight.result && r.shapeRight.result.correct, `right shape result: ${JSON.stringify(r.shapeRight.result)}`);
    assert(r.shapeWrong.result && !r.shapeWrong.result.correct && /Good try/.test(r.shapeWrong.result.text), `wrong shape result: ${JSON.stringify(r.shapeWrong.result)}`);
    for (const a of [r.addRight, r.addWrong]) {
      assert(a.n >= 2 && a.n <= 5 && a.a >= 1 && a.a < a.n, `adding ${a.a} + ${a.n - a.a} out of range`);
      assert(a.prompt.includes(`${a.a} fish + ${a.n - a.a} fish`), `adding prompt: ${a.prompt}`);
      assert(a.options.length === 3 && a.options.includes(String(a.n)), `adding buttons: ${a.options}`);
      assert(a.groups === 2, `adding fish come in ${a.groups} colors, expected 2`);
    }
    assert(r.addRight.stars === 2, `right sum gave ${r.addRight.stars} stars, expected 2`);
    assert(r.addWrong.stars === 0, `wrong sum gave ${r.addWrong.stars} stars`);
    const sumText = (a) => `${a.a} and ${a.n - a.a} make ${a.n}`;
    assert(r.popups.includes(`Yes! ${sumText(r.addRight)}!`), `popups: ${r.popups.join(' | ')}`);
    assert(r.popups.includes(`${sumText(r.addWrong)}. Good try!`), `popups: ${r.popups.join(' | ')}`);
    note(`kinds ${r.kinds.join('→')}; shape "${r.shapeRight.label}" right+wrong; adding ${r.addRight.a}+${r.addRight.n - r.addRight.a} (+2 stars), wrong sum 0 stars`);
    assertNoPageErrors(errors);
    await page.close();
  },
};

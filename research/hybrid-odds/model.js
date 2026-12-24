(function () {
  'use strict';

  const ppm = 1000000;
  const unitsPerContract = 100;
  const accountCapMinor = 100 * unitsPerContract;
  const depthMinor = 300 * unitsPerContract;
  const maxShiftPpm = 80000;

  // Round halves away from zero, matching PostgreSQL numeric round().
  function roundRatio(numerator, denominator) {
    const negative = numerator < 0n;
    const magnitude = negative ? -numerator : numerator;
    const rounded = (2n * magnitude + denominator) / (2n * denominator);
    return negative ? -rounded : rounded;
  }

  // A winning contract pays one Token. grossWinMinor is the ticket's original
  // winning payout in hundredths of a Token, so it also counts hundredths of a contract.
  function priceMarket(baselinePpm, confirmedFills) {
    if (!Number.isInteger(baselinePpm) || baselinePpm < 1 || baselinePpm >= ppm) {
      throw new RangeError('The baseline must be between 1 and 999999 ppm.');
    }
    const accounts = new Map();
    for (const { playerId, side, grossWinMinor } of confirmedFills) {
      if (!playerId || !['YES', 'NO'].includes(side) || !Number.isSafeInteger(grossWinMinor) || grossWinMinor < 1) {
        throw new RangeError('A fill requires a player, a side, and a positive contract quantity.');
      }
      const volume = accounts.get(playerId) || { YES: 0n, NO: 0n };
      volume[side] += BigInt(grossWinMinor);
      accounts.set(playerId, volume);
    }

    const limit = BigInt(accountCapMinor);
    let yes = 0n, no = 0n;
    for (const volume of accounts.values()) {
      const total = volume.YES + volume.NO;
      if (total > limit) {
        const cappedYes = roundRatio(volume.YES * limit, total);
        yes += cappedYes;
        no += limit - cappedYes;
      } else {
        yes += volume.YES;
        no += volume.NO;
      }
    }
    const requestedShift = roundRatio(BigInt(maxShiftPpm) * (yes - no), BigInt(depthMinor) + yes + no);
    const fairYesPpm = Math.max(1, Math.min(ppm - 1, baselinePpm + Number(requestedShift)));
    return { fairYesPpm, shiftPpm: fairYesPpm - baselinePpm, yesVolumeMinor: Number(yes), noVolumeMinor: Number(no) };
  }

  const api = { priceMarket, ppm, unitsPerContract, accountCapMinor, depthMinor, maxShiftPpm };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.SXHybridOdds = api;
})();

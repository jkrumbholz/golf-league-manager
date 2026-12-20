import { HttpError } from '../lib/lambda_handler/util/http';
import {
  canSeat,
  groupsRequired,
  isPickupFormat,
  keepChangeBlocked,
  pickupTeamSize,
} from '../lib/lambda_handler/services/pickup';

describe('pick up games', () => {
  test('four players share one card, five need groups', () => {
    expect(groupsRequired(4)).toBe(false);
    expect(groupsRequired(5)).toBe(true);
  });

  test('a group holds at most four players', () => {
    expect(canSeat(3, 1)).toBe(true);
    expect(canSeat(2, 2)).toBe(true);
    expect(canSeat(3, 2)).toBe(false);
    expect(canSeat(4, 1)).toBe(false);
  });

  test('team size follows the format', () => {
    expect(pickupTeamSize('stroke_play', 4)).toBe(1);
    expect(pickupTeamSize('oceans_6', 4)).toBe(1);
    expect(pickupTeamSize('oceans_11', 4)).toBe(1);
    expect(pickupTeamSize('gauntlet', 4)).toBe(1);
    expect(isPickupFormat('oceans_11')).toBe(true);
    expect(isPickupFormat('gauntlet')).toBe(true);
    expect(isPickupFormat('vegas')).toBe(false);
    expect(pickupTeamSize('best_ball', 3)).toBe(3);
    expect(pickupTeamSize('scramble', null)).toBe(2);
    expect(pickupTeamSize('best_ball_match', 4)).toBe(2);
    expect(() => pickupTeamSize('best_ball', 1)).toThrow(HttpError);
  });

  test('only the host can change a keep or discard once it is set', () => {
    expect(keepChangeBlocked(false, true, false, 4)).toBe(false);
    expect(keepChangeBlocked(true, null, true, 4)).toBe(false);
    expect(keepChangeBlocked(true, true, true, 5)).toBe(false);
    expect(keepChangeBlocked(true, true, false, 4)).toBe(true);
    expect(keepChangeBlocked(true, false, null, null)).toBe(true);
  });
});

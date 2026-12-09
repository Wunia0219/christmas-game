import assert from 'node:assert/strict';
import test from 'node:test';
import { addPlayerScore, rankPlayers, unrankedSettlement } from '../src/ranking/leaderboard.js';

test('tied scores retain achievement order and skip the occupied ranks', () => {
  const players = [
    { phone: 'a', name: '甲', score: 90 },
    { phone: 'b', name: '乙', score: 90 },
    { phone: 'c', name: '丙', score: 60 },
    { phone: 'd', name: '丁', score: 30 },
  ];
  const rows = () => rankPlayers(players.values()).map(p => [p.label, p.rank]);
  assert.deepEqual(rows(), [['甲',1], ['乙',1], ['丙',3], ['丁',4]]);
  addPlayerScore(players[3], 60, players);
  addPlayerScore(players[2], 30, players);
  addPlayerScore(players[0], 0, players);
  assert.deepEqual(rows(), [['甲',1], ['乙',1], ['丁',1], ['丙',1]]);
});

test('a zero-score newcomer stays outside the board and receives no numeric rank', () => {
  const rows = rankPlayers([{ phone: 'a', score: 30 }]);
  const result = unrankedSettlement(rows, '新玩家');
  assert.equal(result.rankings.length, 1);
  assert.equal(result.current.rank, null);
  assert.equal(result.previous.position, 2);
  assert.equal(result.current.label, '新玩家');
});

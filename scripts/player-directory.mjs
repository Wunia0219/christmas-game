import { randomUUID } from 'node:crypto';
import { nicknameTaken, checkPlayerName, playerNameKey, playerNameLimit } from '../src/shared/player-name.js';
import { graphemes } from '../src/shared/graphemes.js';
import { awardRequired, cleanAwardName } from '../src/shared/award-name.js';

export const isProfileId = value => typeof value === 'string' && /^guest-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const isPhone = value => typeof value === 'string' && /^09\d{8}$/.test(value);
const isLegacyId = value => isPhone(value) || /^[a-f0-9]{64}$/.test(value);
const hasLegacyFields = (id, player) => isLegacyId(id) || isLegacyId(player.phone) ||
  Object.hasOwn(player, 'adminPhone') || Object.hasOwn(player, 'loginKey');

export function playerDirectory(players, codec, changed) {
  const seal = (value, scope) => codec ? codec.seal(value, scope) : value;
  const open = (value, scope) => value && (codec ? codec.open(value, scope) : value) || '';
  function byName(name) {
    if (typeof name !== 'string') return;
    const key = playerNameKey(name);
    return [...players.values()].find(p => p.name && playerNameKey(p.name) === key);
  }
  const realName = p => open(p.awardName, 'award:' + p.phone);
  function details(p) {
    return { realName: realName(p), note: open(p.staffNote, 'note:' + p.phone), revision: p.contactRevision || 0 };
  }
  function check({ field, value }) {
    if (field === 'nickname' && typeof value === 'string' && value.trim() && value.length <= 160) {
      return [200, { matched: Boolean(byName(value)) }];
    }
    if (field === 'realName' && cleanAwardName(value)) {
      const key = playerNameKey(value);
      return [200, { matched: [...players.values()].some(p => p.awardName &&
        playerNameKey(open(p.awardName, 'award:' + p.phone)) === key) }];
    }
    return [400, { error: '請確認輸入的內容。' }];
  }
  function edit(data) {
    const p = typeof data.playerId === 'string' && players.get(data.playerId);
    if (!p) return [404,{error:'找不到這位玩家。'}];
    if (Object.keys(data).some(key => !['playerId', 'revision', 'note'].includes(key)) || !Object.hasOwn(data, 'note'))
      return [400, { error: '只能修改備註。' }];
    if (data.revision !== (p.contactRevision || 0)) return [409,{error:'資料已更新，請重新查閱後再編輯。'}];
    if (typeof data.note !== 'string' || data.note.length > 200) return [400, { error: '備註最多 200 字。' }];
    const note = data.note.trim();
    p.staffNote = note ? seal(note, 'note:' + p.phone) : null;
    p.contactRevision=(p.contactRevision || 0)+1;
    changed(); return [200,{}];
  }
  function register(data, {start=false, offline=false, preview=false, score=0, pendingFirstScore=false}={}) {
    const legacyReceipt = offline && data.loginName === undefined && isPhone(data.phone);
    const nickname = legacyReceipt ? data.name : data.loginName;
    if ((!legacyReceipt && data.phone !== undefined) || typeof nickname !== 'string' || !nickname.trim() || nickname.length > 160)
      return [400, { error: '請輸入遊戲暱稱。' }];
    const ticket = data.profileId;
    if (ticket !== undefined && (start || !isProfileId(ticket) || (!offline && !cleanAwardName(data.realName)))) {
      return [400,{error:'剛剛沒有登記成功，請再試一次。'}];
    }
    const sameRegistration = ticket && players.get(ticket);
    const p = sameRegistration || (offline && ticket ? undefined : byName(nickname));
    if (!Number.isSafeInteger((p?.score || 0) + score)) return [400,{error:'累計分數超出上限，請找工作人員。'}];
    if (p?.name) {
      if (!offline && !sameRegistration && data.realName !== undefined) return [409,{error:'這個暱稱已經有人用了，請回上一步再取一個。'}];
      return [200,p];
    }
    if (start) return [409,{error:'請先取個暱稱。'}];
    const checked=checkPlayerName(nickname);
    if (checked.error) return [400,{error:checked.error}];
    if (data.realName === undefined && !offline) return [200,{needsRealName:true}];
    const real=cleanAwardName(data.realName);
    // An old phone-only offline receipt can predate the award-name field.
    if (!real && !(legacyReceipt && data.realName === undefined && !data.profileVersion)) return [400,{error:awardRequired}];
    let name=checked.name;
    if (byName(name)) {
      if (!offline) return [409,{error:nicknameTaken}];
      const chars=Array.from(graphemes.segment(name), part => part.segment);
      for(let n=2;byName(name);n++) name=chars.slice(0,playerNameLimit-String(n).length).join('')+n;
    }
    if (preview) return [200,{name,pending:true}];
    const id = ticket || randomUUID();
    const player = { phone: id, name, score: 0, ...(pendingFirstScore && { pendingFirstScore }) };
    if (real) player.awardName = seal(real, 'award:' + id);
    players.set(id, player);
    changed();
    return [200, player];
  }

  function replaceScope(value, oldScope, newScope) {
    if (!value || !codec) return value;
    const decrypted = codec.open(value, oldScope);
    if (decrypted === null) throw Error('Cannot move encrypted player data');
    return codec.seal(decrypted, newScope);
  }

  function purgeLegacyPhones(runs) {
    let removed = 0;
    const replacements = new Map();
    const updated = new Map();
    for (const [id, player] of players) {
      if (!hasLegacyFields(id, player)) {
        updated.set(id, player);
        continue;
      }
      const { adminPhone, loginKey, ...clean } = player;
      const nextId = isLegacyId(id) ? randomUUID() : id;
      if (nextId !== player.phone) {
        for (const [key, scope] of [['awardName', 'award:'], ['staffNote', 'note:']]) {
          if (clean[key]) clean[key] = replaceScope(clean[key], scope + player.phone, scope + nextId);
        }
        replacements.set(player.phone, nextId);
      }
      if (nextId !== id) replacements.set(id, nextId);
      clean.phone = nextId;
      updated.set(nextId, clean);
      removed++;
    }
    for (const run of runs.values()) {
      const replacement = replacements.get(run.phone);
      if (replacement) run.phone = replacement;
      else if (isLegacyId(run.phone)) { delete run.phone; removed++; }
    }
    if (removed) {
      players.clear();
      for (const [id, player] of updated) players.set(id, player);
      changed();
    }
    return removed;
  }

  function hasLegacyPhones(runs) {
    for (const [id, player] of players) if (hasLegacyFields(id, player)) return true;
    for (const run of runs.values()) if (isLegacyId(run.phone)) return true;
    return false;
  }

  return { register, details, realName, edit, check, purgeLegacyPhones, hasLegacyPhones };
}

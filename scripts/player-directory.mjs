import { randomUUID } from 'node:crypto';
import { nicknameTaken, checkPlayerName, playerNameKey, playerNameLimit } from '../src/shared/player-name.js';
import { graphemes } from '../src/shared/graphemes.js';
import { phoneConflict, isPlayerPhone } from '../src/shared/phone.js';
import { awardRequired, cleanAwardName } from '../src/shared/award-name.js';

export const isProfileId = value => typeof value === 'string' && /^guest-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);

export function playerDirectory(players, playerKey, codec, changed) {
  const seal = (value, scope) => codec ? codec.seal(value, scope) : value;
  const open = (value, scope) => value && (codec ? codec.open(value, scope) : value) || '';
  function byName(name) {
    if (typeof name !== 'string') return;
    const key = playerNameKey(name);
    return [...players.values()].find(p => p.name && playerNameKey(p.name) === key);
  }
  const byPhone = number => {
    if (!isPlayerPhone(number)) return;
    const key = playerKey(number);
    return [...players.values()].find(p => (p.loginKey ?? p.phone) === key);
  };
  function remember(p, number) {
    if (isPlayerPhone(number) && !p.adminPhone) {
      p.adminPhone = seal(number, p.phone);
      changed();
    }
  }
  const realName = p => open(p.awardName, 'award:' + p.phone);
  function details(p) {
    return { phone: open(p.adminPhone,p.phone) || (!codec && isPlayerPhone(p.loginKey ?? p.phone) ? p.loginKey ?? p.phone : null),
      realName: realName(p), note: open(p.staffNote,'note:'+p.phone), revision: p.contactRevision || 0 };
  }
  // Return only the match flag. Private contact details never leave the directory.
  function check({ field, value }, except) {
    if (field === 'phone' && isPlayerPhone(value)) {
      const p = byPhone(value);
      return [200, { matched: Boolean(p && p.phone !== except) }];
    }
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
    if (Object.keys(data).some(k=>!['playerId','revision','phone','note'].includes(k)) ||
        (!Object.hasOwn(data,'phone') && !Object.hasOwn(data,'note'))) return [400,{error:'只能修改電話和備註。'}];
    if (data.revision !== (p.contactRevision || 0)) return [409,{error:'資料已更新，請重新查閱後再編輯。'}];
    if (Object.hasOwn(data,'phone') && !isPlayerPhone(data.phone)) return [400,{error:'請輸入 09 開頭的 10 碼手機號碼。'}];
    if (Object.hasOwn(data,'note') && (typeof data.note!=='string' || data.note.length>200)) return [400,{error:'備註最多 200 字。'}];
    const owner = byPhone(data.phone);
    if (owner && owner !== p) return [409,{error:phoneConflict}];
    if (data.phone) { p.loginKey=playerKey(data.phone); p.adminPhone=seal(data.phone,p.phone); }
    if (data.note !== undefined) p.staffNote=data.note.trim() ? seal(data.note.trim(),'note:'+p.phone) : null;
    p.contactRevision=(p.contactRevision || 0)+1;
    changed(); return [200,{}];
  }
  function register(data, {start=false, offline=false, preview=false, score=0}={}) {
    const nicknameLogin = data.loginName !== undefined;
    if (nicknameLogin && (data.phone !== undefined || typeof data.loginName !== 'string' || !data.loginName.trim() || data.loginName.length>160)) return [400,{error:'請再輸入一次暱稱。'}];
    if (!nicknameLogin && !isPlayerPhone(data.phone)) return [400,{error:'請輸入 09 開頭的 10 碼手機號碼。'}];
    const ticket = data.profileId;
    if (ticket !== undefined && (start || !isProfileId(ticket) || (!offline && !cleanAwardName(data.realName)))) {
      return [400,{error:'剛剛沒有登記成功，請再試一次。'}];
    }
    const sameRegistration = ticket && players.get(ticket);
    let p = sameRegistration || (nicknameLogin ? (offline && ticket ? undefined : byName(data.loginName)) : byPhone(data.phone));
    // An old queued phone receipt can predate a correction and reassignment.
    if (offline && !nicknameLogin && !sameRegistration && !ticket) {
      const old = players.get(playerKey(data.phone));
      if (old?.name && old.name === data.name) p = old;
    }
    if (!Number.isSafeInteger((p?.score || 0) + score)) return [400,{error:'累計分數超出上限，請找工作人員。'}];
    if (p?.name) {
      if (!offline && !nicknameLogin && !sameRegistration && data.profileVersion === 2 && data.realName !== undefined) {
        return [409,{error:'這支手機號碼已經登記過了，請回上一步用手機號碼繼續。'}];
      }
      if (nicknameLogin && !offline && !sameRegistration && data.realName !== undefined) return [409,{error:'這個暱稱已經有人用了，請回上一步再取一個。'}];
      if (!preview && (!p.loginKey || p.loginKey === playerKey(data.phone || ''))) remember(p,data.phone);
      return [200,p];
    }
    if (start) return [409,{error:'請先取個暱稱。'}];
    if (!nicknameLogin && data.name === undefined) return [200,{needsName:true}];
    const checked=checkPlayerName(nicknameLogin ? data.loginName : data.name);
    if (checked.error) return [400,{error:checked.error}];
    if (nicknameLogin && data.realName === undefined && !offline) return [200,{needsRealName:true}];
    const real=cleanAwardName(data.realName);
    // An old phone-only offline receipt can predate the award-name field.
    if (!real && !(offline && !nicknameLogin && data.realName===undefined && !data.profileVersion)) return [400,{error:awardRequired}];
    let name=checked.name;
    if (byName(name)) {
      if (!offline) return [409,{error:nicknameTaken}];
      const chars=Array.from(graphemes.segment(name), part => part.segment);
      for(let n=2;byName(name);n++) name=chars.slice(0,playerNameLimit-String(n).length).join('')+n;
    }
    if (preview) return [200,{name,pending:true}];
    const loginKey=nicknameLogin ? null : playerKey(data.phone);
    const id=p?.phone || ticket || (loginKey && !players.has(loginKey) ? loginKey : randomUUID());
    p={...p,phone:id,name,score:p?.score || 0,loginKey};
    if (real) p.awardName=seal(real,'award:'+id);
    remember(p,data.phone);
    players.set(id,p); changed(); return [200,p];
  }
  return {register,details,realName,edit,check};
}

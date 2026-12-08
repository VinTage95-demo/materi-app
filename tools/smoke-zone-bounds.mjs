/*
 * Phạm vi vùng theo kiểu Excel: "Từ cột → Đến cột" (1.3.23, user 15/10).
 *
 * Màn hình mới cho người dùng nhập **hai mép của một vùng** chứ không phải ba
 * con số ranh giới. Hai cách nhập phải đổ về cùng một bộ `zones`, và kéo mép
 * sang trái phải thật sự đổi — bản cũ clamp ngược về chỗ cũ rồi im lặng.
 */
import { ZONES, normalizeZones, zoneRange, setZoneBound, toggleAgreementZone, zoneOfColumn } from '../src/tracking.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

const LETTER = (i) => {
  let n = i;
  let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};
const columns = Array.from({ length: 15 }, (_, index) => ({ index, label: LETTER(index) }));

/* Bộ ranh giới của 8412: Chung A:D, Đề bài E:G, Đệ trình I:K, Khác L:O. */
const base = normalizeZones({ commonEnd: 3, proposalStart: 8, reviewStart: 11 }, columns);
const span = (zones, key) => {
  const r = zoneRange(columns, zones, key);
  return r.columns.length ? `${LETTER(r.start)}:${LETTER(r.end)}` : '—';
};
const all = (zones) => ZONES.map((z) => `${z.label} ${span(zones, z.key)}`).join(' · ');

check('đọc phạm vi bốn vùng của 8412', all(base),
  'Chung A:D · Đề bài E:H · Hợp đồng — · Đệ trình I:K · Khác L:O');

/* ---------------------------------------- 1. hai ô nhập, một con số ranh giới */
const byCommonEnd = setZoneBound(base, columns, 'common', 'end', 1);
const byContractStart = setZoneBound(base, columns, 'contract', 'start', 2);
check('sửa mép phải Chung = sửa mép trái Đề bài', byCommonEnd, byContractStart);
check('Chung A:B thì Đề bài chạy từ C', all(byCommonEnd),
  'Chung A:B · Đề bài C:H · Hợp đồng — · Đệ trình I:K · Khác L:O');

const byProposalStart = setZoneBound(base, columns, 'proposal', 'start', 6);
const byContractEnd = setZoneBound(base, columns, 'contract', 'end', 5);
check('mép trái Đệ trình = mép phải Đề bài (không có Hợp đồng)', byProposalStart, byContractEnd);
check('Đệ trình kéo về G', all(byProposalStart),
  'Chung A:D · Đề bài E:F · Hợp đồng — · Đệ trình G:K · Khác L:O');

const byReviewStart = setZoneBound(base, columns, 'review', 'start', 13);
const byProposalEnd = setZoneBound(base, columns, 'proposal', 'end', 12);
check('mép trái Khác = mép phải Đệ trình', byReviewStart, byProposalEnd);
check('Khác đẩy về N', all(byReviewStart),
  'Chung A:D · Đề bài E:H · Hợp đồng — · Đệ trình I:M · Khác N:O');

/* ---------------------------------------------------- 2. kéo sang trái có hiệu lực */
/*
 * Kéo về trái thì các vùng trước phải nhường chỗ thật. Vùng bị bóp hết thành
 * rỗng là chuyện có thể xảy ra — bảng phạm vi hiện ngay chữ "—" nên người dùng
 * thấy, khác hẳn bản cũ: clamp ngược về chỗ cũ rồi không đổi một chữ.
 */
const pulled = setZoneBound(base, columns, 'proposal', 'start', 2);
check('kéo Đệ trình về C: Chung giữ được A:B, Đề bài rỗng', all(pulled),
  'Chung A:B · Đề bài — · Hợp đồng — · Đệ trình C:K · Khác L:O');
check('cột B vẫn thuộc Chung', zoneOfColumn(1, pulled), 'common');

const pulledReview = setZoneBound(base, columns, 'review', 'start', 5);
check('kéo Khác về F: Đệ trình chỉ còn E, Đề bài rỗng', all(pulledReview),
  'Chung A:D · Đề bài — · Hợp đồng — · Đệ trình E:E · Khác F:O');

/* ------------------------------------------------------------ 3. mép ngoài cùng */
check('mép trái Chung không đổi được', setZoneBound(base, columns, 'common', 'start', 4), base);
check('mép phải Khác không đổi được', setZoneBound(base, columns, 'review', 'end', 9), base);

/* -------------------------------------------------- 4. bật / tắt vùng Hợp đồng */
const withAgreement = toggleAgreementZone(base, columns, true);
check('bật Hợp đồng lấy cột cuối của Đề bài', all(withAgreement),
  'Chung A:D · Đề bài E:G · Hợp đồng H:H · Đệ trình I:K · Khác L:O');
check('cột H thuộc Hợp đồng', zoneOfColumn(7, withAgreement), 'agreement');

const widened = setZoneBound(withAgreement, columns, 'agreement', 'start', 5);
check('kéo mép trái Hợp đồng về F', all(widened),
  'Chung A:D · Đề bài E:E · Hợp đồng F:H · Đệ trình I:K · Khác L:O');

const moved = setZoneBound(widened, columns, 'agreement', 'end', 8);
check('kéo mép phải Hợp đồng sang I thì Đệ trình lùi', all(moved),
  'Chung A:D · Đề bài E:E · Hợp đồng F:I · Đệ trình J:K · Khác L:O');

check('tắt Hợp đồng thì Đề bài chạy liền tới Đệ trình', all(toggleAgreementZone(moved, columns, false)),
  'Chung A:D · Đề bài E:I · Hợp đồng — · Đệ trình J:K · Khác L:O');
check('tắt rồi tắt nữa không đổi gì', toggleAgreementZone(base, columns, false), base);

/* Đề bài chỉ còn một cột thì không có chỗ mở Hợp đồng. */
const tight = normalizeZones({ commonEnd: 3, proposalStart: 5, reviewStart: 11 }, columns);
check('Đề bài một cột: bật Hợp đồng không ăn mất nó', toggleAgreementZone(tight, columns, true), tight);

/* ---------------------------------------------------------- 5. không ra ngoài sheet */
/*
 * Đệ trình luôn phải còn ít nhất một cột (ràng buộc của `normalizeZones`), nên
 * Chung không nuốt được cột cuối: kéo quá tay thì nó dừng ở N, chứ không tràn
 * ra ngoài sheet rồi sinh ranh giới âm.
 */
const far = setZoneBound(base, columns, 'common', 'end', 99);
check('kéo mép quá cột cuối vẫn nằm trong sheet',
  [far.commonEnd, far.proposalStart, far.reviewStart], [13, 14, 15]);
check('Chung dừng ở N để Đệ trình còn cột O', all(far),
  'Chung A:N · Đề bài — · Hợp đồng — · Đệ trình O:O · Khác —');

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);

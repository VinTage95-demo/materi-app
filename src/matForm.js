import { normalize } from './tracking.js';
import { specDetailsText } from './specTable.js';
import { compareValues, contentTokens, parseQty, tiviNote } from './valueCheck.js';

/*
 * MAT form model.
 *
 * One definition of what each form row asks and where each side's answer comes
 * from, shared by the on-screen comparison and the .xlsx export so the file the
 * user sends out says exactly what the screen showed them.
 *
 * The verdict is deliberately conservative: Ti-MAT can see that a field is
 * empty and how much wording the two sides share, but it cannot judge technical
 * equivalence — so it never writes "đạt". It states what it observed and leaves
 * the decision with the reviewer.
 */

/*
 * Rows of a MAT form and where each side's answer comes from.
 *
 * `reads` names the Tracking fields a row draws on, as `zone.field`. The
 * builder functions below stay authoritative for the value; `reads` states the
 * same dependency in a form a person — or the mapping canvas — can read, so a
 * row's origin is visible without tracing code.
 */
export const formRows = [
  {
    key: 'general',
    /*
     * Dòng này đồ thị **không nói hết được**.
     *
     * Giá trị thật là tên nhóm vật liệu, đọc từ dòng banner phía trên vật liệu
     * chứ không từ một cột nào — bàn mapping chỉ nối được cột với ô. Nên đây là
     * đường nối để *nhìn*, còn giá trị vẫn do logic dựng sẵn điền; `graphOwned`
     * nói rõ điều đó thay vì để bộ xuất âm thầm lấy nhầm.
     */
    graphOwned: false,
    reads: [{ from: 'common.item' }, { from: 'common.location' }, { from: 'proposal.details', side: 'proposal' }],
    match: ['mo ta chung', 'general requirement', 'general'],
    label: 'Mô tả chung / General requirement',
    /*
     * The general row states the material's family, and states it three times.
     *
     * The approved SA-ST02 dossier writes "STONE" into CONTRACT REF.,
     * REQUIREMENTS and CONTRACTOR PROPOSAL alike: this row says what kind of
     * thing is being submitted, not what the spec of it is — that belongs to
     * Technical data below, which carries the same text either way.
     *
     * A sheet whose Tracking row sits under no banner has no family to state,
     * so it falls back to naming the item and where it goes rather than
     * leaving the top row of the form blank.
     */
    contractRef: (r) => sectionName(r.section),
    /*
     * 1.3.19: dòng Mô tả chung là **tên vật liệu**, không kèm vị trí.
     *
     * Form MAT đã có ô "Vị trí lắp đặt / Applied Location" ở đầu tờ; ghép vị trí
     * vào đây nữa là cùng một thông tin nằm hai chỗ, và ô Mô tả chung của bản
     * mẫu FB-88 chỉ ghi đúng một chữ "FABRIC". Không có tên vật liệu thì mới lấy
     * vị trí — thà có còn hơn để trống.
     */
    contract: (r) => sectionName(r.section) || r.item || r.location,
    proposal: (r) => sectionName(r.section) || r.proposal.details,
  },
  {
    key: 'image',
    reads: [{ from: 'contract.imageRef' }, { from: 'proposal.image' }],
    match: ['hinh anh', 'image for reference', 'image'],
    label: 'Hình ảnh tham khảo / Image for reference',
    contract: (r) => r.contract.imageRef,
    proposal: (r) => r.proposal.image,
    contractImages: (r) => r.contract.images,
    proposalImages: (r) => r.proposal.images,
  },
  {
    key: 'brand',
    reads: [
      { from: 'contract.details', rule: 'named', arg: 'brand, thuong hieu, name, ten' },
      { from: 'contract.details', rule: 'named', arg: 'code, ma, ma hieu', when: 'empty' },
      { from: 'proposal.details', rule: 'named', arg: 'brand, thuong hieu, name, ten' },
      { from: 'proposal.details', rule: 'named', arg: 'code, ma, ma hieu', when: 'empty' },
      /*
       * Motip chuẩn đặt **tên sản phẩm ở dòng đầu, không nhãn** — không có
       * "Brand:" nào để tìm (1.3.28). Nối vào **cuối** danh sách: khoá của đơn
       * mapping mang số thứ tự nguồn, chèn vào giữa là mọi đơn đã lưu trỏ sai.
       */
      { from: 'contract.details', rule: 'headline' },
      { from: 'proposal.details', rule: 'headline' },
    ],
    match: ['thuong hieu', 'brand'],
    label: 'Thương hiệu / Brand',
    /*
     * Brand is the product name, not the factory. The reference form keeps all
     * three apart: brand "Marble Green Napoli", manufacturer "Xiamen Jiaxing",
     * supplier "WINSTONE". Reading the manufacturer column into all three put
     * the factory's phone number under Thương hiệu.
     */
    /*
     * Không có nhãn Brand thì lấy nhãn Code — đó là **tên sản phẩm** chứ không
     * phải mã Tracking: "Napoli green", "FENIX 0029". Bản mẫu chủ đầu tư gửi
     * lại đặt đúng tên ấy vào ô Thương hiệu. Nhãn Type vẫn dành riêng cho dòng
     * Loại, nên hai dòng không giẫm lên nhau.
     */
    /* `proposal.brand` chỉ có sau khi đồng bộ PMTK; xem chú thích ở SYNC_FIELDS. */
    contract: (r) => headline(r.contract.details)
      || namedValue(r.contract.details, ['brand', 'thuong hieu', 'name', 'ten'])
      || namedValue(r.contract.details, ['code', 'ma', 'ma hieu']),
    proposal: (r) => r.proposal.brand
      || headline(r.proposal.details)
      || namedValue(r.proposal.details, ['brand', 'thuong hieu', 'name', 'ten'])
      || namedValue(r.proposal.details, ['code', 'ma', 'ma hieu']),
    spec: (spec) => namedValue(spec, ['brand', 'thuong hieu', 'name']),
  },
  {
    key: 'manufacturer',
    /* Cột riêng trước; Tracking nào chỉ ghi trong khối thì đọc nhãn (1.3.28). */
    reads: [
      { from: 'contract.manufacturer' },
      { from: 'proposal.manufacturer' },
      /* Tracking nào chỉ ghi nhà sản xuất **trong khối** thì đọc nhãn (1.3.28). */
      { from: 'contract.details', rule: 'named', arg: 'manufacturer, nha san xuat' },
      { from: 'proposal.details', rule: 'named', arg: 'manufacturer, nha san xuat' },
    ],
    match: ['nha san xuat', 'manufacturer'],
    label: 'Nhà sản xuất / Manufacturer',
    contract: (r) => r.contract.manufacturer || namedValue(r.contract.details, ['manufacturer', 'nha san xuat']),
    proposal: (r) => r.proposal.manufacturer || namedValue(r.proposal.details, ['manufacturer', 'nha san xuat']),
    spec: (spec) => namedValue(spec, ['manufacturer', 'nha san xuat', 'factory']),
  },
  {
    key: 'model',
    reads: [
      { from: 'contract.details', rule: 'named', arg: 'type, model, code' },
      { from: 'common.code', side: 'contract', when: 'empty' },
      { from: 'proposal.details', rule: 'named', arg: 'type, model, code' },
    ],
    match: ['loai/ model', 'loai / model', 'model'],
    label: 'Loại / Model',
    contract: (r) => namedValue(r.contract.details, ['type', 'model', 'code']) || r.code,
    proposal: (r) => namedValue(r.proposal.details, ['type', 'model', 'code']),
    spec: (spec) => namedValue(spec, ['type', 'model', 'code']),
  },
  {
    key: 'size',
    /*
     * Dòng có nhãn trước, lọc theo nội dung sau (1.3.28).
     *
     * `sizes` quét cả ô tìm dòng nào có mm/cm, nên khi khối có mục "Thông số
     * kỹ thuật" nó bốc luôn mấy dòng độ dày, định lượng trong ấy ra — đúng chỗ
     * anh Vinh gọi là "dàn trải". Motip chuẩn có hẳn một dòng "Kích thước,
     * chủng loại:", đọc nó là xong.
     *
     * Không truyền "chung loai": từ ấy nằm trong cả nhóm `size` lẫn nhóm
     * `type`, nên nó kéo theo "loai"/"model" và dòng Loại/Model bị bắt nhầm.
     */
    reads: [
      { from: 'contract.details', rule: 'sizes' },
      { from: 'proposal.details', rule: 'sizes' },
    ],
    match: ['kich thuoc', 'size'],
    label: 'Kích thước, chủng loại / Size',
    contract: (r) => sizeLine(r.contract.details),
    proposal: (r) => sizeLine(r.proposal.details),
    spec: (spec) => sizeLine(spec),
  },
  {
    key: 'technical',
    /*
     * Đọc **đúng mục "Thông số kỹ thuật"**, không đổ cả khối (1.3.28).
     *
     * Dòng này trước đây không mang quy tắc nào, nên nó lấy nguyên ô: xuất xứ,
     * nhà sản xuất, nhà cung cấp, loại, kích thước dồn hết vào một ô của form.
     * Tracking nào **không** theo motip (không có mục ấy) thì vẫn lấy cả khối —
     * thà rộng còn hơn trống.
     */
    reads: [
      { from: 'contract.details' },
      { from: 'proposal.details' },
      /* Mục "Thông số kỹ thuật:" của motip chuẩn (1.3.28), nối vào cuối. */
      { from: 'contract.details', rule: 'named', arg: 'thong so ky thuat' },
      { from: 'proposal.details', rule: 'named', arg: 'thong so ky thuat' },
    ],
    match: ['thong so ki thuat', 'thong so ky thuat', 'technical data'],
    label: 'Thông số kĩ thuật / Technical data',
    contract: (r) => namedValue(r.contract.details, ['thong so ky thuat']) || r.contract.details,
    proposal: (r) => namedValue(r.proposal.details, ['thong so ky thuat']) || r.proposal.details,
    spec: (spec) => namedValue(spec, ['thong so ky thuat']) || spec,
  },
  {
    key: 'leadtime',
    reads: [{ from: 'review.leadtime' }],
    match: ['tien do cung cap', 'leadtime', 'lead time'],
    label: 'Tiến độ cung cấp / Leadtime',
    contract: () => '',
    proposal: (r) => r.review?.leadtime || '',
  },
  {
    key: 'test',
    reads: [{ from: 'review.coCq' }],
    match: ['kiem tra tai nha may', 'thi nghiem', 'inspection', 'test'],
    label: 'CO / CQ, kiểm định',
    contract: () => '',
    proposal: (r) => r.review?.coCq || '',
  },
  {
    key: 'remarks',
    reads: [{ from: 'review.remarks', side: 'proposal' }],
    match: ['ghi chu', 'remark'],
    label: 'Ghi chú / Remarks',
    contract: () => '',
    proposal: (r) => r.review?.remarks || '',
  },
  {
    key: 'origin',
    reads: [
      { from: 'contract.details', rule: 'named', arg: 'origin, noi xuat xu, xuat xu, made in' },
      { from: 'contract.manufacturer', rule: 'statedOrigin' },
      { from: 'proposal.details', rule: 'named', arg: 'origin, noi xuat xu, xuat xu, made in' },
      { from: 'proposal.manufacturer', rule: 'statedOrigin' },
    ],
    label: 'Nơi xuất xứ / Origin',
    match: ['noi xuat xu', 'origin', 'xuat xu'],
    /*
     * Tracking has no origin column. Only report an origin the source actually
     * states — "nhà cung cấp trong nước" is a statement of origin, a company
     * name is not. Guessing a country from a manufacturer's name would put
     * invented content into a client-facing dossier.
     */
    contract: (r) => namedValue(r.contract.details, ['origin', 'noi xuat xu', 'xuat xu', 'made in'])
      || statedOrigin(r.contract.manufacturer),
    proposal: (r) => namedValue(r.proposal.details, ['origin', 'noi xuat xu', 'xuat xu', 'made in'])
      || statedOrigin(r.proposal.manufacturer),
    spec: (spec) => namedValue(spec, ['origin', 'noi xuat xu', 'xuat xu', 'made in']),
  },
  {
    key: 'supplier',
    reads: [
      { from: 'contract.details', rule: 'named', arg: 'supplier, nha cung cap, ncc' },
      { from: 'proposal.details', rule: 'named', arg: 'supplier, nha cung cap, ncc' },
      /* 1.3.20: bên đề bài cũng có cột Nhà cung cấp — trước đây chỉ bên đệ trình được đọc. */
      { from: 'contract.manufacturer', when: 'empty' },
      { from: 'proposal.manufacturer', when: 'empty' },
    ],
    label: 'Nhà cung cấp / Supplier',
    match: ['nha cung cap', 'supplier'],
    contract: (r) => namedValue(r.contract.details, ['supplier', 'nha cung cap', 'ncc'])
      || r.contract.manufacturer,
    proposal: (r) => namedValue(r.proposal.details, ['supplier', 'nha cung cap', 'ncc'])
      || r.proposal.manufacturer,
    spec: (spec) => namedValue(spec, ['supplier', 'nha cung cap', 'ncc']),
  },
  /*
   * Tracking carries nothing for these. The submission column stays empty —
   * writing "Cần bổ sung" there would read as though the contractor had put it
   * in the form. The to-do belongs in the evaluation column, which is where
   * `verdictFor` puts it.
   */
  {
    key: 'warranty',
    reads: [],
    label: 'Thời gian bảo hành / Warranty',
    match: ['bao hanh', 'warranty'],
    /*
     * Warranty is settled by the contract itself, so the form states that in
     * CONTRACT REF. and leaves both sides N/A. Confirmed against the owner's
     * approved SA-ST02 dossier, where this is the one orange cell carrying
     * text rather than N/A.
     */
    contractRef: () => 'Thỏa thuận hợp đồng/ Contract Agreement',
    contract: () => '',
    proposal: () => '',
    needsSupplierFile: true,
  },
  {
    key: 'packing',
    reads: [],
    label: 'Đóng gói, lưu trữ, vận chuyển / Packing',
    match: ['dong goi', 'luu tru', 'packing', 'storage', 'handling'],
    contract: () => '',
    proposal: () => '',
    needsSupplierFile: true,
  },
];

/*
 * The material's family, as CONTRACT REF. states it.
 *
 * Tracking groups its materials under banner rows — "ST — STONE (ĐÁ)",
 * "GL — GLASS / MIRROR (KÍNH)" — and every material below one belongs to it.
 * The approved SA-ST02 dossier writes that family in CONTRACT REF. on the
 * general row, in English and without the code prefix: "STONE". So the code
 * before the dash and the Vietnamese gloss in brackets come off, and anything
 * that does not follow the pattern is passed through untouched rather than
 * trimmed by guesswork.
 */

/**
 * Một `reads` đã chuẩn hoá: `'contract.details'` hay `{ from, rule, arg, side, when }`.
 *
 * Hai dạng cùng tồn tại vì phần lớn dòng chỉ cần nói đọc từ đâu, còn vài dòng
 * phải nói cả **trích ra sao** — `brand` lấy nhãn brand trong khối spec, `size`
 * lọc dòng kích thước. Không mang được quy tắc ấy sang đồ thị thì nối đồ thị
 * vào bộ xuất là làm hồ sơ xấu đi: cả bốn dòng cùng nhận nguyên khối spec.
 */
export function readsOf(row) {
  return (row.reads || []).map((r) => (typeof r === 'string' ? { from: r } : r));
}

/** Dòng form mà đồ thị nói được trọn vẹn, tức bộ xuất có thể nghe theo nó. */
export const graphOwns = (row) => row.graphOwned !== false && readsOf(row).length > 0;

export function sectionName(section) {
  const text = String(section || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const afterCode = text.replace(/^[A-Z]{1,4}\s*[—–-]\s*/, '');
  const withoutGloss = afterCode.replace(/\s*\([^)]*\)\s*$/, '');
  return withoutGloss.trim() || text;
}

/**
 * Giá trị của một nhãn trong khối "Type: Marble" — **kể cả nhãn song ngữ**.
 *
 * Tracking của nhà thầu ghi nhãn theo hai thứ tiếng: `Type / Loại : Marble`,
 * `Thickness/ Chiều dày : 18 ± 2 mm`. So nguyên cụm thì không nhãn nào khớp,
 * nên cả Loại lẫn Kích thước trong hồ sơ xuất ra đều ra "N/A" trong khi
 * Tracking ghi rõ ràng — đúng những ô mà bản mẫu chủ đầu tư gửi lại có nội dung.
 *
 * Nên nhãn được tách theo dấu gạch chéo và chỉ cần **một vế khớp** là đủ.
 */
/*
 * Từ đồng nghĩa của nhãn, gom theo **đúng tính chất dòng MAT** (chốt 22/09).
 *
 * Danh sách dựng từ vốn từ thật của Tracking 8412 REV13: 75 nhãn khác nhau —
 * "Nhà cung cấp", "NƠI xuất xứ", "Loại/Model", "Kích thước, chủng loại",
 * "Thành phần cấu tạo", "Hãng – nhãn hiệu", "Width / Khổ giấy"…
 *
 * Nguyên tắc khi thêm từ: một từ chỉ vào **một dòng MAT**, theo nghĩa nó đang
 * mang trong hồ sơ, không theo cảm giác gần nghĩa. Vì vậy:
 *   - "Material / Chất liệu" nằm ở **thông số kỹ thuật** (trong 8412 nó ghi
 *     "96% PVC, 1.5% Polyester"), không phải dòng Loại;
 *   - "Mã sản phẩm / Product code" là **mã**, không phải thương hiệu;
 *   - "Hãng – nhãn hiệu" là **thương hiệu**, không phải nhà sản xuất.
 */
const LABEL_ALIASES = {
  /* Loại / Model — chủng loại vật liệu. */
  type: ['loai', 'model', 'chung loai', 'kieu', 'category', 'phan loai', 'material type', 'loai vat lieu'],
  model: ['loai', 'type', 'ma hieu', 'chung loai', 'kieu', 'model no', 'model number', 'product type'],

  /* Mã sản phẩm. */
  code: ['ma', 'ma hieu', 'ma san pham', 'ma vat lieu', 'ma vt', 'product code', 'item code', 'article', 'ref', 'reference', 'sku'],

  /* Thương hiệu / tên sản phẩm. */
  brand: ['thuong hieu', 'nhan hieu', 'hang', 'hang nhan hieu', 'ten', 'ten san pham', 'ten thuong mai', 'name', 'product name', 'firm', 'trademark', 'brand name'],

  /* Nhà sản xuất. */
  manufacturer: ['nha san xuat', 'nsx', 'hang san xuat', 'nha may', 'nha may sx', 'factory', 'maker', 'producer', 'manufactor', 'manufacture', 'manufacturer name'],

  /* Nhà cung cấp. */
  supplier: ['nha cung cap', 'ncc', 'don vi cung cap', 'nha phan phoi', 'vendor', 'provider', 'distributor', 'supply', 'supplier name'],

  /* Nơi xuất xứ. Không nhận "co" — nhãn "Công ty…" sẽ bị bắt nhầm. */
  origin: ['xuat xu', 'xuat su', 'noi xuat xu', 'nuoc san xuat', 'quoc gia', 'made in', 'made-in', 'country of origin', 'country', 'origin', 'source'],

  /* Kích thước, chủng loại — gồm cả khổ, bề rộng, độ dày, quy cách. */
  size: ['kich thuoc', 'chung loai', 'quy cach', 'quy cach ky thuat', 'kho', 'kho rong', 'kho giay', 'chieu rong', 'chieu dai', 'chieu cao', 'do day', 'do dai', 'be day',
    'dimension', 'dimensions', 'dim', 'thickness', 'width', 'length', 'height', 'chip size', 'sheet size', 'size series', 'size', 'series', 'format'],
  thickness: ['do day', 'be day', 'day', 'thickness', 'kich thuoc', 'size'],

  /* Thông số kỹ thuật — thành phần và đặc tính của vật liệu. */
  /* Không nhận "content": nó ăn nhầm "Độ ẩm / Moisture Content" (đo trên SA-WD12). */
  composition: ['thanh phan', 'thanh phan cau tao', 'cau tao', 'chat lieu', 'material', 'vat lieu', 'composition', 'structure'],
  /*
   * Chỉ nhãn **nói về chính thông số kỹ thuật**. Đã thử thêm "Finish", "Tiêu
   * chuẩn", "Định mức phủ", "Độ bền": đo trên 8412 REV13 thì ô Thông số kỹ
   * thuật co lại còn đúng một dòng ("Hairline", "Greenlabbel Singapore",
   * "9–12 m²/L") trong khi trước đó nó mang cả khối DETAILS — mất thông tin.
   * Một nhãn phụ không được thay cả khối, nên bỏ chúng ra.
   */
  'thong so ky thuat': ['thong so ki thuat', 'technical data', 'technical', 'specification', 'spec', 'dac tinh', 'tinh nang', 'thong so', 'technical specification', 'technical specs', 'performance'],
};

/* Nhãn thật hay dính thêm phần trong ngoặc hoặc dấu đầu dòng: "- Kích thước (mm)". */
const cleanLabel = (part) => normalize(part).replace(/\(.*?\)/g, ' ').replace(/^[\s\-–—•*]+/, '').replace(/\s+/g, ' ').trim();

/*
 * **Motip chuẩn** của khối mô tả trong Tracking (1.3.28, user 16/10).
 *
 * Anh Vinh đặt sẵn khuôn này trong chính file Tracking (ghi chú ô E8 của
 * 261008_8443_MSBROX_DANHMUCVATLIEU_R0.xlsx), và 24/24 vật liệu của 8443 viết
 * đúng theo nó:
 *
 *     NEW CALACATTA MARBLE                 ← dòng 1, KHÔNG nhãn: tên sản phẩm
 *     Nơi xuất xứ: Italy (CO Trung Quốc)
 *     Nhà sản xuất: Xiamen Jiaxing IMP. AND EXP. CO., LTD
 *     Nhà cung cấp: Winstone Co., Ltd
 *     Loại/Model: New Calacatta Marble – Đá marble tự nhiên
 *     Kích thước, chủng loại: Dài 2000–2900 mm × Rộng 1500–1900 mm × Dày 18 mm
 *     Thông số kỹ thuật:                   ← nhãn MỞ KHỐI, giá trị ở các dòng sau
 *     Bề mặt hoàn thiện: Đánh bóng (Polished).
 *     Trọng lượng riêng: 2,85–3 g/cm³.
 *     Độ hút nước: 0,11%.
 *
 * Hai chỗ luật cũ không đọc được, và đó đúng là hai chỗ anh Vinh báo sai:
 *
 *   1. "Thông số kỹ thuật:" **không có giá trị trên cùng dòng**. `namedValue`
 *      trả '' rồi dừng, nên ô Thông số kĩ thuật bên đệ trình ra rỗng; còn dòng
 *      form ấy vốn không mang quy tắc nào nên bên đề bài **đổ nguyên cả khối** —
 *      cả xuất xứ, nhà sản xuất, nhà cung cấp dồn vào một ô. Đó là chỗ "dàn trải".
 *   2. Tên sản phẩm nằm ở **dòng đầu không nhãn**, không có "Brand:" nào để tìm.
 *
 * `SECTION_EDGES` là ranh giới của một khối: gặp nhãn cùng cấp khác là hết.
 * Nhãn con bên trong ("Bề mặt hoàn thiện", "Thành phần", "Độ bền"…) không nằm
 * trong bộ này nên được giữ lại trọn vẹn.
 */
const MOTIF_KEYS = ['origin', 'manufacturer', 'supplier', 'type', 'size', 'thong so ky thuat'];

const SECTION_EDGES = () => MOTIF_KEYS.map((key) => labelKeys([key]));

/* Dòng này có phải một nhãn cùng cấp **khác** nhãn đang đọc không. */
function startsAnotherSection(line, mine) {
  const at = String(line).indexOf(':');
  if (at < 0) return false;
  const parts = String(line).slice(0, at).split(/[/|–—]/).map(cleanLabel).filter(Boolean);
  if (!parts.length) return false;
  return SECTION_EDGES().some((edge) => {
    if (edge === mine) return false;
    return parts.some((part) => labelMatches(part, edge));
  });
}

/*
 * Dòng **tên sản phẩm**: dòng chữ đầu tiên không mang nhãn nào.
 *
 * "NEW CALACATTA MARBLE", "8816SD", "Translucent PVC-FILM" — đây là thứ form
 * MAT gọi là Thương hiệu. Khối nào mở thẳng bằng "Nơi xuất xứ:" thì không có
 * dòng này, và hàm trả rỗng chứ không lấy bừa nhãn đầu tiên.
 */
export function headline(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return '';
  const isLabelled = (line) => { const at = line.indexOf(':'); return at > 0 && at <= 40; };
  /*
   * Chỉ nhận khi khối **đúng motip**: dòng đầu không nhãn, và phía dưới có ít
   * nhất một dòng mang nhãn.
   *
   * Bảng 8091 viết nhãn **không có dấu hai chấm** ("Brand Dp Céline", "DESIGN
   * Georges") — ở đó mọi dòng đều trông như dòng tên sản phẩm, nên lấy dòng
   * đầu là lấy bừa. Đo được: nhận "DESIGN Georges" trong khi thương hiệu thật
   * là "Dp Céline".
   */
  if (isLabelled(lines[0])) return '';
  if (!lines.slice(1).some(isLabelled)) return '';
  return lines[0];
}

/*
 * Bảng đồng nghĩa, chuẩn hoá sẵn một lần (1.3.12).
 *
 * Nội dung không đổi — vẫn là "từ nào thì kéo theo cả nhóm từ ấy". Chỉ khác
 * chỗ làm: trước đây mỗi lần đọc một ô là duyệt lại cả bảng và chuẩn hoá lại
 * từng từ đồng nghĩa; đo trên dự án 010 là 1.340 lần gọi, 1,15 giây — tức hơn
 * một nửa thời gian mở tab Form. Nay dựng đúng một lần lúc nạp module.
 */
const ALIAS_INDEX = (() => {
  const index = new Map();
  const join = (term, group) => {
    if (!term) return;
    if (!index.has(term)) index.set(term, new Set());
    const bucket = index.get(term);
    group.forEach((other) => { if (other) bucket.add(other); });
  };
  Object.entries(LABEL_ALIASES).forEach(([base, aliases]) => {
    const group = [cleanLabel(base), ...aliases.map(cleanLabel)].filter(Boolean);
    join(cleanLabel(base), group);
    group.forEach((term) => join(term, group));
  });
  return index;
})();

/* Cùng một bộ nhãn được hỏi lại cho từng vật liệu — nhớ kết quả, đừng dựng lại. */
const labelKeyCache = new Map();

function labelKeys(keys) {
  const cacheKey = keys.join('␟');
  const cached = labelKeyCache.get(cacheKey);
  if (cached) return cached;
  const out = new Set();
  keys.forEach((key) => {
    const clean = cleanLabel(key);
    if (!clean) return;
    out.add(clean);
    (ALIAS_INDEX.get(clean) || []).forEach((term) => out.add(term));
  });
  labelKeyCache.set(cacheKey, out);
  return out;
}

/*
 * Khớp theo **từ trọn vẹn**, không theo chuỗi con (sửa 22/09).
 *
 * Bản cũ so hai chiều bằng `includes`, nên nhãn "Công ty…" khớp với từ khoá
 * "co" của Xuất xứ, và một từ khoá dài khớp với nhãn ngắn bất kỳ nằm trong nó.
 * Nay một vế nhãn khớp khi: bằng đúng từ khoá, bắt đầu bằng từ khoá rồi tới
 * ranh giới từ ("Kích thước phủ bì" ↔ "kich thuoc"), hoặc chứa trọn từ khoá
 * như một cụm từ ("Bề mặt hoàn thiện" ↔ "hoan thien").
 */
function labelMatches(part, wanted) {
  if (!part) return false;
  for (const key of wanted) {
    if (!key) continue;
    if (part === key) return true;
    if (part.startsWith(`${key} `) || part.startsWith(`${key},`)) return true;
    if (part.includes(` ${key} `) || part.endsWith(` ${key}`)) return true;
  }
  return false;
}

export function namedValue(text, keys, { colonOnly = false } = {}) {
  const wanted = labelKeys(keys);
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const at = line.indexOf(':');
    if (at < 0) continue;
    /* Nhãn song ngữ tách bằng "/", "|", "–": "Type / Loại", "Hãng – nhãn hiệu". */
    const parts = line.slice(0, at).split(/[/|–—]/).map(cleanLabel).filter(Boolean);
    if (!parts.some((part) => labelMatches(part, wanted))) continue;
    const sameLine = line.slice(at + 1).trim();
    if (sameLine) return sameLine;
    /*
     * Nhãn **mở khối**: "Thông số kỹ thuật:" rồi giá trị nằm ở các dòng sau,
     * tới nhãn cùng cấp kế tiếp hoặc hết ô. Bản cũ trả '' ngay tại đây và
     * **dừng hẳn**, nên cả khối thông số bị mất.
     */
    const block = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      if (startsAnotherSection(lines[j], wanted)) break;
      const clean = lines[j].trim();
      if (clean) block.push(clean);
    }
    if (block.length) return block.join('\n');
    /* Nhãn rỗng mà sau nó cũng không có gì — đi tiếp, đừng khoá cả hàm ở đây. */
  }
  if (colonOnly) return '';
  /*
   * Nhãn **không có dấu hai chấm** (1.3.15, Tracking 8091 cột F).
   *
   * Có bảng ghi "Brand Dp Céline", "Color 102 Cream", "Useable Width in cm 295"
   * — nhãn và giá trị chỉ cách nhau một khoảng trắng. Luật cũ đòi dấu ":" nên
   * mọi dòng như thế ra rỗng, và người dùng thấy ô đề bài trống hoặc đổ nguyên
   * cả khối. Chỉ nhận khi nhãn đứng **đầu dòng** và còn chữ phía sau: "Brand Dp
   * Céline" thì lấy "Dp Céline", còn "Total Composition 100% Polyester" không
   * khớp khoá "composition" vì nhãn không đứng đầu — thà bỏ sót còn hơn đoán.
   */
  for (const line of lines) {
    const clean = String(line || '').trim();
    if (!clean || clean.includes(':')) continue;
    const words = clean.split(/\s+/);
    /* Nhãn ngắn nhất trước: "Brand Dp Céline" phải ra "Dp Céline", không phải "Céline". */
    for (let take = 1; take <= Math.min(4, words.length - 1); take += 1) {
      const head = cleanLabel(words.slice(0, take).join(' '));
      /*
       * Khớp **trọn vẹn**, không nhận nhãn nằm lọt giữa dòng (1.3.28).
       *
       * `labelMatches` cố ý rộng cho dòng có dấu hai chấm ("Bề mặt hoàn thiện"
       * khớp "hoan thien"). Mang cái rộng ấy sang đây thì "Useable Width in cm
       * 295" khớp "width" và trả về "in cm 295" — mất mất hai chữ đầu. Dòng
       * không có dấu hai chấm thì nhãn phải đứng đúng đầu dòng, đúng như chú
       * thích ngay trên đã hứa.
       */
      if (!head || !labelMatches(head, wanted)) continue;
      const rest = words.slice(take).join(' ').trim();
      if (rest) return rest;
    }
  }
  return '';
}

/*
 * Dòng **Kích thước, chủng loại** (1.3.28).
 *
 * Nhãn trước, lọc nội dung sau. Đo trên 22 vật liệu của 8443: cách lọc nội
 * dung trả **rỗng** cho 4 mã vì câu "Theo bản vẽ thiết kế và yêu cầu thực tế
 * của dự án." không có mm/cm nào — đọc nhãn thì ra đủ. Ngược lại, bảng 8091
 * viết nhãn **không có dấu hai chấm** ("Useable Width in cm 295"), ở đó đọc
 * nhãn cắt mất hai chữ đầu, nên phần đọc nhãn chỉ nhận dòng có dấu hai chấm
 * và nhường phần còn lại cho bộ lọc nội dung.
 */
export function sizeLine(text) {
  return namedValue(text, ['kich thuoc', 'quy cach', 'dimension'], { colonOnly: true }) || sizes(text);
}

function sizes(text) {
  const found = String(text || '')
    .split('\n')
    .filter((line) => /(thickness|size|series|format|dimension|dimensions|dim|width|length|height|kich thuoc|quy cach|chung loai|kho|chieu rong|chieu dai|chieu cao|do day|be day|\d+\s*(mm|cm|m)\b)/i.test(line))
    .map((line) => {
      const at = line.indexOf(':');
      return at >= 0 ? line.slice(at + 1).trim() : line.trim();
    })
    .filter(Boolean);
  return found.join('\n');
}

/*
 * Phrases the contract uses to defer a choice to the contractor. Matched only
 * when the requirement *is* the deferral — a long spec that happens to mention
 * the contractor is still a real requirement.
 */
const DEFERRAL_PHRASES = [
  'propose by contractor', 'proposed by contractor', 'to be proposed',
  'by contractor', 'nha thau de xuat', 'de xuat boi nha thau',
  'theo de xuat cua nha thau', 'to be confirmed', 'tbc',
];

function isDeferral(text) {
  const clean = normalize(text);
  if (!clean || clean.length > 42) return false;
  return DEFERRAL_PHRASES.some((phrase) => clean.includes(normalize(phrase)));
}

function tokens(text) {
  return new Set(
    normalize(text)
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 2),
  );
}

/*
 * Only an origin the source actually states. A company name says who makes the
 * material, not where it comes from, so it is never reported as an origin —
 * guessing one would put invented content into a client-facing dossier.
 */
export function statedOrigin(manufacturer) {
  /*
   * Nguồn **nói thẳng** xuất xứ thì đọc, đừng đoán (1.3.28).
   *
   * Luật này vốn viết cho cột Nhà sản xuất — ở đó chỉ có "trong nước" /
   * "nhập khẩu" để dựa vào. Nhưng người dùng kéo nó lên cả khối mô tả, nơi có
   * hẳn dòng "Nơi xuất xứ: Italy (CO Trung Quốc)", và nó trả rỗng: đo trên
   * 8443 chỉ 6/24 mã ra được xuất xứ trong khi khối có sẵn 17.
   */
  const noi = namedValue(manufacturer, ['origin', 'noi xuat xu', 'xuat xu', 'made in']);
  if (noi) return noi;
  const text = normalize(manufacturer);
  if (!text) return '';
  if (text.includes('trong nuoc') || text.includes('viet nam')) return 'Trong nước (theo Tracking)';
  if (text.includes('vietnam') || text.includes('viet-nam')) return 'Việt Nam (theo Tracking)';
  if (text.includes('nhap khau') || text.includes('import')) return 'Nhập khẩu (theo Tracking)';
  return '';
}

/** Which Ti-MAT row answers a given form item label. */
export function matchFormRow(label) {
  const text = normalize(label);
  if (!text) return null;
  return formRows.find((row) => row.match.some((needle) => text.includes(normalize(needle)))) || null;
}

const SPEC_LABEL = 'Spec gốc';

/*
 * Fields a spec sheet can answer, in the order a reviewer reads them off the
 * page. Cropping one field at a time is what makes the spec usable as a source:
 * a single OCR blob of the whole sheet has to be re-parsed by guesswork, and
 * the guess is what used to put a factory's phone number under Thương hiệu.
 */
export const SPEC_FIELDS = [
  { key: 'brand', label: 'Thương hiệu', hint: 'Tên sản phẩm, không phải nhà máy' },
  { key: 'model', label: 'Loại / Model', hint: 'Type, model hoặc mã sản phẩm' },
  { key: 'origin', label: 'Nơi xuất xứ', hint: 'Made in / CO' },
  { key: 'manufacturer', label: 'Nhà sản xuất', hint: 'Nhà máy sản xuất' },
  { key: 'supplier', label: 'Nhà cung cấp', hint: 'Đơn vị cung cấp / thương mại' },
  { key: 'size', label: 'Kích thước', hint: 'Dày, dài, rộng, series' },
  { key: 'technical', label: 'Thông số kỹ thuật', hint: 'Khối mô tả kỹ thuật' },
];

export const specFieldLabel = (key) => SPEC_FIELDS.find((f) => f.key === key)?.label || key;

export const NA = 'N/A';

/*
 * Ô form mẫu tô cam là câu trả lời của chính form ("N/A", "Thỏa thuận hợp
 * đồng"): bộ xuất giữ nguyên chữ trong mẫu, không tính lại. Một danh sách màu
 * dùng chung cho bộ xuất (`lockedCellRefs`) và bộ đọc bố cục (`readFormLayout`),
 * để bàn mapping biết đúng những ô ấy giữ theo mẫu như file xuất.
 */
export const LOCKED_FILLS = new Set(['FFC000', 'FFBF00', 'FF9900', 'ED7D31']);

/*
 * The delivered form follows the reference document's conventions, which are
 * not the app's:
 *
 *   - a cell with nothing to say reads "N/A", never blank;
 *   - CONTRACT REF. carries the contract clause, not the material code;
 *   - EVALUATION BY CONTRACTOR is one sentence the contractor writes, repeated
 *     down the rows — Ti-MAT no longer scores rows in the file it hands over.
 *
 * Machine verdicts still exist, but only on screen, where they are a reviewer's
 * aid rather than a claim made to the client.
 */
export function formValue(text) {
  const clean = String(text ?? '').trim();
  return clean || NA;
}

/**
 * The contractor's own words for a material.
 *
 * Order: what the reviewer typed in Ti-MAT, else a column they mapped after
 * REMARKS, else nothing — Ti-MAT never writes this sentence itself.
 */
export function contractorEvaluation(record, typed = '') {
  return String(typed || record?.review?.evaluation || '').trim();
}

/**
 * EVALUATION cell for one row, following the reference form.
 *
 * The same sentence goes down every answered row; rows where neither side says
 * anything read "N/A", exactly as in the sample.
 */
export function evaluationCell(row, requirement, answer, sentence, hasImages = false, contractRef = '') {
  /*
   * A row counts as answered if anything in it speaks: a picture, either answer
   * column, or a contract reference. Warranty has only the last of those and
   * still carries the contractor's sentence in the approved dossier, while
   * factory-inspection and packing read N/A right across.
   */
  const hasContent = hasImages || !!String(requirement).trim() || !!String(answer).trim()
    || !!String(contractRef).trim();
  if (!hasContent) return NA;
  return String(sentence || '').trim() || NA;
}

/**
 * Giá trị Spec gốc của một dòng MAT — **đề bài**, không phải đệ trình (1.3.13).
 *
 * Ba nguồn, theo mức chắc chắn giảm dần:
 *  1. ô người duyệt tự cắt/nhập cho đúng dòng ấy (`specFields`) — có người chỉ tay;
 *  2. chữ spec đã xác nhận cho cả mã (`specText`);
 *  3. hàng bảng spec gốc đọc theo cột (`specRow`), dựng lại thành khối
 *     “Nhãn: giá trị” rồi cho **chính hàm `spec()` của dòng ấy** đọc — cùng
 *     bộ nhãn, cùng quy tắc trích với mọi nơi khác trong app.
 */
export function specValueFor(row, { specText = '', specFields = {}, specRow = null } = {}) {
  const cropped = (specFields?.[row.key]?.text || '').trim();
  if (cropped) return { text: cropped, from: 'crop' };
  const fromText = (row.spec?.(specText) || '').trim();
  if (fromText) return { text: fromText, from: 'text' };
  const fromTable = specRow ? (row.spec?.(specDetailsText(specRow)) || '').trim() : '';
  if (fromTable) return { text: fromTable, from: 'table' };
  return { text: '', from: '' };
}

/**
 * Split a row's submission side into what the contractor put in Tracking and
 * what the original spec says.
 *
 * 1.3.13 (user 26/09): Spec gốc **đi về nhóm đề bài**, nên nó không còn được
 * dán kèm vào ô đệ trình nữa. Để cả hai chỗ thì hai bên giống hệt nhau và mọi
 * dòng sẽ báo “trùng khớp” — spec tự làm chứng cho chính nó. Ô đệ trình từ nay
 * đúng bằng chữ nhà thầu nộp trong Tracking; `spec` trả về cho bên gọi dùng ở
 * phía đề bài.
 */
export function buildAnswer(row, record, specText = '', specFields = {}, specRow = null) {
  const tracking = (row.proposal?.(record) || '').trim();
  const { text: spec } = specValueFor(row, { specText, specFields, specRow });
  return { tracking, spec, combined: tracking };
}

/**
 * Verdict for one form row.
 *
 * Scored on the Tracking submission only. OCR text must never inflate it —
 * measured on real data, a noisy crop turned a genuinely divergent row into
 * "Có trùng khớp". Rows with no source at all report the gap instead.
 */
export function verdictFor(row, requirement, answer, spec = '', { tivi = null } = {}) {
  const v = verdictCore(row, requirement, answer, spec);
  /*
   * 2.0.04: căn cứ Ti-Vi cho số đệ trình (quy cách thông dụng của nhóm vật liệu).
   * Chỉ thêm một dòng cho người duyệt — không đổi mức đánh giá.
   */
  const kt = tivi?.specs?.length ? tiviNote(answer, row?.label || '', tivi.specs, tivi.group) : null;
  return kt ? { ...v, tivi: kt.note, tiviInList: kt.inList } : v;
}

function verdictCore(row, requirement, answer, spec) {
  if (row?.needsSupplierFile) {
    return {
      level: 'missing',
      label: 'Cần bổ sung',
      note: 'Tracking không có dữ liệu cho mục này; lấy từ hồ sơ nhà cung cấp trước khi phát hành.',
    };
  }

  const hasSpec = !!String(spec).trim();
  const hasRequirement = !!String(requirement).trim();
  const hasTracking = !!String(answer).trim();

  if (hasSpec && !hasTracking) {
    return hasRequirement
      ? {
        level: 'missing',
        label: 'Chỉ có trong spec',
        note: `Đề bài dòng này lấy từ Spec gốc (${SPEC_LABEL}); Tracking chưa có nội dung nhà thầu nộp cho mục ấy.`,
      }
      : {
        level: 'extra',
        label: 'Chỉ có trong spec',
        note: 'Đề bài không yêu cầu; nội dung này đọc từ Spec gốc, cần người duyệt xác nhận.',
      };
  }

  const verdict = judge(requirement, answer);
  if (!hasSpec) return verdict;
  return {
    ...verdict,
    note: `${verdict.note} Đề bài dòng này lấy từ Spec gốc, không phải từ cột hợp đồng của Tracking.`,
  };
}

/**
 * Compare one row's two sides.
 *
 * Overlap is shared vocabulary, not equivalence — reported as evidence for the
 * reviewer, never converted into a pass.
 */
export function judge(requirement, answer) {
  const hasRequirement = !!requirement.trim();
  const hasAnswer = !!answer.trim();
  const deferred = isDeferral(requirement);

  if (!hasRequirement && !hasAnswer) return { level: 'none', label: 'Không có yêu cầu', note: 'Cả hai bên đều trống.' };

  /*
   * "Propose by contractor" is the contract handing the choice over, not a
   * specification to match. Scoring it as a mismatch flooded the review with
   * false blockers and buried the real divergences.
   */
  if (deferred) {
    return hasAnswer
      ? {
        level: 'review',
        label: 'HĐ để nhà thầu đề xuất',
        note: 'Hợp đồng không chốt nội dung này mà để nhà thầu đề xuất; cần người duyệt chấp thuận đề xuất, không phải đối chiếu trùng khớp.',
      }
      : {
        level: 'missing',
        label: 'Chưa đề xuất',
        note: 'Hợp đồng để nhà thầu đề xuất nhưng nhà thầu chưa trình nội dung nào.',
      };
  }

  if (hasRequirement && !hasAnswer) return { level: 'missing', label: 'Chưa đệ trình', note: 'Đề bài có yêu cầu nhưng nhà thầu chưa trình nội dung tương ứng.' };
  if (!hasRequirement && hasAnswer) return { level: 'extra', label: 'Ngoài đề bài', note: 'Nhà thầu trình thêm nội dung không có trong đề bài; cần người duyệt xác nhận.' };

  if (requirement.startsWith('[') && answer.startsWith('[')) {
    return { level: 'review', label: 'Hai bên đều có ảnh', note: 'So sánh hình phải do người duyệt nhìn trực tiếp; Ti-MAT chỉ xác nhận cả hai bên có ảnh.' };
  }
  if (/khong thuoc sow/.test(normalize(answer))) {
    return { level: 'missing', label: 'Ghi "Không thuộc SOW"', note: 'Nhà thầu ghi ngoài phạm vi; cần PM xác nhận trước khi đóng dòng này.' };
  }

  /*
   * 2.0.04: so GIÁ TRỊ trước (8423 GR-GL: "Độ dày: 5-12mm" ↔ "Độ dày: 10mm" bị
   * báo trùng 2/3 từ khoá — hai từ trùng là chính nhãn). Có số để so thì số
   * quyết định; không thì đếm từ NỘI DUNG, đã bỏ nhãn đầu dòng và từ khung.
   */
  const so = compareValues(requirement, answer);
  if (so) {
    return so.ok
      ? { level: 'review', label: so.label, note: `${so.note} Vẫn cần người duyệt kết luận.` }
      : { level: 'diverge', label: so.label, note: `${so.note} Đọc kỹ hai cột trước khi chấp nhận.` };
  }
  let a = contentTokens(requirement);
  let b = contentTokens(answer);
  if (!a.size) {
    /* Đề bài chỉ có nhãn + số, và số hai bên khớp (compareValues không bắt lệch). */
    const rq = parseQty(requirement);
    if (rq.values.length || rq.dims.length) {
      return { level: 'review', label: 'Cùng số liệu', note: 'Số liệu hai bên khớp nhau. Vẫn cần người duyệt kết luận tương đương.' };
    }
    a = tokens(requirement);
    b = tokens(answer);
  }
  const shared = [...a].filter((token) => b.has(token));
  const ratio = a.size ? shared.length / a.size : 0;
  if (ratio >= 0.5) {
    return { level: 'review', label: 'Có trùng khớp', note: `Trùng ${shared.length}/${a.size} từ khoá của đề bài. Vẫn cần người duyệt kết luận tương đương.` };
  }
  return {
    level: 'diverge',
    label: 'Khác đề bài',
    note: `Chỉ trùng ${shared.length}/${a.size} từ khoá. Đọc kỹ hai cột trước khi chấp nhận.`,
  };
}


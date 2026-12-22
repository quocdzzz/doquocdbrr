import assert from "node:assert/strict";
import JSZip from "jszip";
import { COMMANDS } from "../src/commands/index.js";
import { extractDocxSource, extractFileSource, recordRecentFileMessage, getRecentDocx, getRecentFile } from "../src/commands/giaibaitap.js";
import { solveDocxBuffer, buildSolvedDocxFromText, buildFormattedRuns, findParagraphRanges, extractParagraphContent, ommlToText, latexToReadableText } from "../src/services/docx-solver.js";
import { extractHomeworkFromBuffer } from "../src/services/file-homework-extractor.js";
import { askGeminiMultimodalJson, askGeminiText, HOMEWORK_GEMINI_MODELS } from "../src/services/gemini.js";

// 1. Command registration
assert.ok(COMMANDS.giaibaitap, "giaibaitap command should be registered");
for (const alias of ["gbt", "giaiword", "giaifile"]) {
  assert.ok(COMMANDS.giaibaitap.aliases.includes(alias), `Missing alias: ${alias}`);
}

// 2. extractDocxSource checks
{
  const fromUrl = extractDocxSource({ data: {} }, "https://example.com/de_thi.docx");
  assert.equal(fromUrl.url, "https://example.com/de_thi.docx");
  assert.equal(fromUrl.fileName, "de_thi.docx");

  const fromDirect = extractDocxSource({
    data: { content: { href: "https://zalo.me/file/abc", title: "baitap_toan.docx" } },
  });
  assert.equal(fromDirect.url, "https://zalo.me/file/abc");
  assert.equal(fromDirect.fileName, "baitap_toan.docx");

  const fromQuote = extractDocxSource({
    data: {
      quote: {
        attach: JSON.stringify({ href: "https://zalo.me/file/xyz", title: "tracnghiem.docx" }),
      },
    },
  });
  const fromQuoteParams = extractDocxSource({
    data: {
      quote: {
        attach: {
          title: "de_ly.docx",
          params: JSON.stringify({ fileUrl: "https://zalo.me/file/params123" }),
        },
      },
    },
  });
  assert.equal(fromQuoteParams.url, "https://zalo.me/file/params123");
  assert.equal(fromQuoteParams.fileName, "de_ly.docx");

  recordRecentFileMessage({
    threadId: "thread_999",
    data: { msgType: "share.file", content: { href: "https://zalo.me/file/recent", title: "hoa.docx" } },
  });
  const recent = getRecentDocx("thread_999");
  assert.equal(recent.url, "https://zalo.me/file/recent");
  assert.equal(recent.fileName, "hoa.docx");
}

// 3. Build a real .docx buffer with MCQ, inline MCQ, True/False (table + plain), and an embedded image
async function buildSampleDocx() {
  const zip = new JSZip();
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/q1.png"/>
</Relationships>`;

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Câu 1: Thủ đô Việt Nam là?</w:t></w:r></w:p>
    <w:p><w:r><w:t>A. TP.HCM</w:t></w:r></w:p>
    <w:p><w:r><w:t>B. Hà Nội</w:t></w:r></w:p>
    <w:p><w:r><w:t>C. Đà Nẵng</w:t></w:r></w:p>
    <w:p><w:r><w:t>Câu 2: 1 + 1 = ?</w:t></w:r></w:p>
    <w:p><w:r><w:t>A. 1    B. 2    C. 3    D. 4</w:t></w:r></w:p>
    <w:p><w:t>Câu 3: Đúng hay Sai?</w:t></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>a) Nước sôi ở 100 độ C.</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Đúng</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Sai</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t>b) Mặt trời quay quanh Trái Đất.</w:t></w:r></w:p>
    <w:p><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r></w:p>
  </w:body>
</w:document>`;

  zip.file("word/document.xml", docXml);
  zip.file("word/_rels/document.xml.rels", relsXml);
  zip.file("word/media/q1.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return zip.generateAsync({ type: "nodebuffer" });
}

const sampleBuf = await buildSampleDocx();
let capturedChunk = null;

const { buffer: solvedBuf, stats } = await solveDocxBuffer(sampleBuf, {
  solveChunkFn: async (chunk) => {
    capturedChunk = chunk;
    return {
      answers: [
        { type: "mcq", questionRef: "Câu 1", highlightParagraphs: [2], highlightOption: "B" },
        { type: "mcq", questionRef: "Câu 2", highlightParagraphs: [5], highlightOption: "B" },
        {
          type: "tf_group",
          questionRef: "Câu 3",
          items: [
            { paragraphIndex: 8, result: "Đúng", highlightText: "Đúng" },
            { paragraphIndex: 10, result: "Sai", highlightText: "" },
          ],
        },
        { type: "insert_answer", questionRef: "Ảnh", insertAfterParagraph: 11, answerText: "Đáp án: C" },
      ],
    };
  },
});

assert.equal(stats.mcq, 2);
assert.equal(stats.tf, 2);
assert.equal(stats.inserted, 1);
assert.equal(stats.total, 5);

// Verify image was extracted in chunk
const imgBlock = capturedChunk.find((b) => b.images.length > 0);
assert.ok(imgBlock, "Expected embedded image block to be extracted");
assert.equal(imgBlock.images[0].mimeType, "image/png");

// Verify output .docx XML has yellow highlights in the right places
const outZip = await JSZip.loadAsync(solvedBuf);
const outXml = await outZip.file("word/document.xml").async("string");
const outRanges = findParagraphRanges(outXml);
const outParagraphs = outRanges.map((r) => outXml.slice(r.start, r.end));

// P2 ("B. Hà Nội") should be highlighted, P1 ("A. TP.HCM") should NOT
assert.ok(outParagraphs[2].includes('<w:highlight w:val="yellow"/>'), "P2 should be highlighted");
assert.ok(!outParagraphs[1].includes('<w:highlight w:val="yellow"/>'), "P1 should not be highlighted");

// P5 ("A. 1    B. 2    C. 3    D. 4") should highlight ONLY "B. 2"
assert.ok(outParagraphs[5].includes('<w:highlight w:val="yellow"/>'), "P5 should contain highlight");
assert.ok(outParagraphs[5].includes("<w:t xml:space=\"preserve\">A. 1    </w:t>") || outParagraphs[5].includes(">A. 1    <"), "A. 1 should remain unhighlighted");
assert.ok(outParagraphs[5].includes('<w:highlight w:val="yellow"/></w:rPr><w:t>B. 2</w:t>'), "B. 2 should be highlighted");

// P8 ("Đúng" cell) highlighted, P9 ("Sai" cell) NOT highlighted
assert.ok(outParagraphs[8].includes('<w:highlight w:val="yellow"/>'), "Đúng cell should be highlighted");
assert.ok(!outParagraphs[9].includes('<w:highlight w:val="yellow"/>'), "Sai cell should not be highlighted");

// P10 ("b) Mặt trời quay quanh Trái Đất.") should have " → Sai" appended and highlighted
assert.ok(outParagraphs[10].includes("→ Sai"), "P10 should have appended Sai");
assert.ok(outParagraphs[10].includes('<w:highlight w:val="yellow"/>'), "P10 appended text should be highlighted");

// P12 (inserted after P11 image) should contain "Đáp án: C" highlighted
assert.equal(extractParagraphContent(outParagraphs[12]).text, "Đáp án: C");
assert.ok(outParagraphs[12].includes('<w:highlight w:val="yellow"/>'), "Inserted answer should be highlighted");

// 4. Test all 4 question types (mcq, tf_group, short_answer, essay) with deep explanations
async function buildAllTypesDocx() {
  const zip = new JSZip();
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Câu 1: Nghiệm của phương trình 2x - 6 = 0 là:</w:t></w:r></w:p>
    <w:p><w:r><w:t>A. x = 2</w:t></w:r></w:p>
    <w:p><w:r><w:t>B. x = 3</w:t></w:r></w:p>
    <w:p><w:r><w:t>Câu 2: Xét tính đúng sai:</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>a) 2 là số nguyên tố chẵn duy nhất.</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Đúng</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Sai</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t>Câu 3 (Trả lời ngắn): Tính diện tích hình vuông cạnh 5 cm.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Câu 4 (Tự luận): Giải phương trình x² - 5x + 6 = 0.</w:t></w:r></w:p>
  </w:body>
</w:document>`;
  zip.file("word/document.xml", docXml);
  return zip.generateAsync({ type: "nodebuffer" });
}

const allTypesBuf = await buildAllTypesDocx();
const { buffer: allSolvedBuf, stats: allStats } = await solveDocxBuffer(allTypesBuf, {
  solveChunkFn: async () => ({
    answers: [
      {
        type: "mcq",
        questionRef: "Câu 1",
        highlightParagraphs: [2],
        highlightOption: "B",
        explainAfterParagraph: 2,
        explanation: "💡 Giải thích chi tiết:\n• Chuyển vế: 2x = 6 ⇒ x = 3.",
      },
      {
        type: "tf_group",
        questionRef: "Câu 2",
        items: [{ paragraphIndex: 5, result: "Đúng", highlightText: "Đúng", reason: "2 chỉ chia hết cho 1 và 2." }],
      },
      {
        type: "short_answer",
        questionRef: "Câu 3",
        insertAfterParagraph: 7,
        answerText: "Đáp án: 25 cm²",
        explanation: "💡 Giải thích chi tiết:\n• Công thức: S = a² = 5² = 25 (cm²).",
      },
      {
        type: "essay",
        questionRef: "Câu 4",
        insertAfterParagraph: 8,
        answerText: "✍️ Lời giải Tự luận (Câu 4) — Tập nghiệm S = {2; 3}",
        explanation: "📝 Phân tích đề & hướng giải:\n• Tính Δ = (-5)² - 4·1·6 = 1 > 0.\n• Suy ra x₁ = 2, x₂ = 3.",
      },
    ],
  }),
});

assert.equal(allStats.mcq, 1);
assert.equal(allStats.tf, 1);
assert.equal(allStats.shortAnswer, 1);
assert.equal(allStats.essay, 1);
assert.equal(allStats.explained, 4);
assert.equal(allStats.total, 4);

const allOutZip = await JSZip.loadAsync(allSolvedBuf);
const allOutXml = await allOutZip.file("word/document.xml").async("string");
const allOutText = findParagraphRanges(allOutXml)
  .map((r) => extractParagraphContent(allOutXml.slice(r.start, r.end)).text)
  .join("\n");

assert.ok(allOutText.includes("Chuyển vế: 2x = 6"), "MCQ explanation should be inserted");
assert.ok(allOutText.includes("2 chỉ chia hết cho 1 và 2."), "TF reason should be inserted");
assert.ok(allOutText.includes("Đáp án: 25 cm²"), "Short answer should be inserted");
assert.ok(allOutText.includes("Công thức: S = a² = 5² = 25"), "Short answer explanation should be inserted");
assert.ok(allOutText.includes("Tập nghiệm S = {2; 3}"), "Essay header should be inserted");
assert.ok(allOutText.includes("Tính Δ = (-5)² - 4·1·6 = 1 > 0"), "Essay step-by-step explanation should be inserted");

// 5. Verify OpenAI fallback when Gemini fails or key is missing
{
  let calledOpenAiJson = false;
  const jsonRes = await askGeminiMultimodalJson(
    "system",
    [{ text: "Câu 1: 1+1=?" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }],
    {
      key: "",
      openaiFallbackKey: "sk-test-fallback",
      fetchImpl: async (url, init) => {
        assert.ok(url.endsWith("/chat/completions"), "Should call OpenAI chat/completions");
        const body = JSON.parse(init.body);
        assert.equal(body.response_format?.type, "json_object");
        assert.equal(body.messages[1].content[1].type, "image_url");
        calledOpenAiJson = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: JSON.stringify({ answers: [{ type: "short_answer" }] }) } }] }),
        };
      },
    },
  );
  assert.ok(calledOpenAiJson, "Expected OpenAI JSON fallback to be called");
  assert.equal(jsonRes.answers[0].type, "short_answer");

  let calledOpenAiText = false;
  const textRes = await askGeminiText("Giải 2x=4", {
    key: "bad-gemini-key",
    openaiFallbackKey: "sk-test-fallback",
    fetchImpl: async (url) => {
      if (url.includes("generativelanguage.googleapis.com")) {
        return { ok: false, status: 401, text: async () => "invalid key" };
      }
      calledOpenAiText = true;
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: "x = 2" } }] }),
      };
    },
  });
  assert.ok(calledOpenAiText, "Expected OpenAI text fallback on Gemini 401");
  assert.equal(textRes, "x = 2");
}

// 6. Test OMML math formula extraction in Word (.docx)
{
  const pWithMath = `<w:p><w:r><w:t>Tính: </w:t></w:r><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:r><m:t> + </m:t></m:r><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup><m:r><m:t> - </m:t></m:r><m:rad><m:deg/><m:e><m:r><m:t>9</m:t></m:r></m:e></m:rad></m:oMath></w:p>`;
  const { text } = extractParagraphContent(pWithMath);
  assert.ok(text.includes("(1)/(2)"), `Expected fraction (1)/(2), got: ${text}`);
  assert.ok(text.includes("x^(2)"), `Expected power x^(2), got: ${text}`);
  assert.ok(text.includes("√(9)"), `Expected radical √(9), got: ${text}`);
  assert.equal(ommlToText("<m:oMath><m:sSub><m:e><m:t>a</m:t></m:e><m:sub><m:t>n</m:t></m:sub></m:sSub></m:oMath>"), "a_(n)");
}

// 7. Test multi-format file recognition & extraction
{
  // PDF
  const pdfBuf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "utf8");
  const pdfRes = await extractHomeworkFromBuffer(pdfBuf, { fileName: "de_toan.pdf" });
  assert.equal(pdfRes.kind, "pdf");
  assert.equal(pdfRes.parts[0].inlineData.mimeType, "application/pdf");

  // Excel .xlsx
  const xlsxZip = new JSZip();
  xlsxZip.file("xl/workbook.xml", `<workbook><sheets><sheet name="BaiTap" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  xlsxZip.file("xl/sharedStrings.xml", `<sst><si><t>Câu 1</t></si><si><t>Tổng</t></si></sst>`);
  xlsxZip.file("xl/worksheets/sheet1.xml", `<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><f>SUM(A2:B2)</f><v>15</v></c></row></sheetData></worksheet>`);
  const xlsxBuf = await xlsxZip.generateAsync({ type: "nodebuffer" });
  const xlsxRes = await extractHomeworkFromBuffer(xlsxBuf, { fileName: "bangtinh.xlsx" });
  assert.equal(xlsxRes.kind, "text");
  assert.ok(xlsxRes.textContent.includes("=== BaiTap ==="));
  assert.ok(xlsxRes.textContent.includes("Câu 1 | Tổng | 15 [=SUM(A2:B2)]"));

  // PowerPoint .pptx
  const pptxZip = new JSZip();
  pptxZip.file("ppt/slides/slide1.xml", `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Câu 1: Định luật Ôm là gì?</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  pptxZip.file("ppt/media/img1.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const pptxBuf = await pptxZip.generateAsync({ type: "nodebuffer" });
  const pptxRes = await extractHomeworkFromBuffer(pptxBuf, { fileName: "baigiang.pptx" });
  assert.equal(pptxRes.kind, "multimodal");
  assert.ok(pptxRes.textContent.includes("Slide 1"));
  assert.ok(pptxRes.textContent.includes("Định luật Ôm"));
  assert.equal(pptxRes.parts[0].inlineData.mimeType, "image/png");

  // OpenDocument .odt
  const odtZip = new JSZip();
  odtZip.file("mimetype", "application/vnd.oasis.opendocument.text");
  odtZip.file("content.xml", `<office:document-content><office:body><office:text><text:p>Giải hệ phương trình x + y = 5</text:p></office:text></office:body></office:document-content>`);
  const odtBuf = await odtZip.generateAsync({ type: "nodebuffer" });
  const odtRes = await extractHomeworkFromBuffer(odtBuf, { fileName: "baitap.odt" });
  assert.equal(odtRes.kind, "text");
  assert.ok(odtRes.textContent.includes("Giải hệ phương trình x + y = 5"));

  // Legacy .doc (UTF-16LE text inside binary)
  const docText = "Cau 1: Giai phuong trinh bac hai x^2 - 4 = 0.";
  const docBuf = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), Buffer.from(docText, "utf16le")]);
  const docRes = await extractHomeworkFromBuffer(docBuf, { fileName: "de_cu.doc" });
  assert.equal(docRes.kind, "text");
  assert.ok(docRes.textContent.includes("Giai phuong trinh bac hai"));

  // RTF, HTML, Python code
  const rtfRes = await extractHomeworkFromBuffer(Buffer.from("{\\rtf1\\ansi Bai tap Toan\\par 2+2=?}", "latin1"), { fileName: "bt.rtf" });
  assert.ok(rtfRes.textContent.includes("Bai tap Toan"));
  const htmlRes = await extractHomeworkFromBuffer(Buffer.from("<html><body><h1>Câu 1</h1><p>H2O là gì?</p></body></html>"), { fileName: "bt.html" });
  assert.ok(htmlRes.textContent.includes("H2O là gì?"));
  const pyRes = await extractHomeworkFromBuffer(Buffer.from("def solve(x):\n    return x * 2\n"), { fileName: "bai1.py" });
  assert.equal(pyRes.kind, "text");
  assert.ok(pyRes.textContent.includes("def solve(x):"));

  // Audio .mp3
  const mp3Res = await extractHomeworkFromBuffer(Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00", "latin1"), { fileName: "listening.mp3" });
  assert.equal(mp3Res.kind, "audio");
  assert.equal(mp3Res.parts[0].inlineData.mimeType, "audio/mpeg");

  // ZIP bundle
  const bundleZip = new JSZip();
  bundleZip.file("de.txt", "Câu 1: 5 * 5 = ?");
  bundleZip.file("hinh.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const bundleBuf = await bundleZip.generateAsync({ type: "nodebuffer" });
  const bundleRes = await extractHomeworkFromBuffer(bundleBuf, { fileName: "bo_de.zip" });
  assert.equal(bundleRes.kind, "multimodal");
  assert.ok(bundleRes.textContent.includes("Câu 1: 5 * 5 = ?"));
  assert.equal(bundleRes.parts.length, 1);

  // Recent file recording for PDF and Photo
  recordRecentFileMessage({
    threadId: "thread_pdf",
    data: { msgType: "share.file", content: { href: "https://zalo.me/file/de123", title: "de_thi.pdf" } },
  });
  const recentPdf = getRecentFile("thread_pdf");
  assert.equal(recentPdf.fileName, "de_thi.pdf");

  // Homework model priority checks (fast Flash first, Pro as fallback)
  assert.equal(HOMEWORK_GEMINI_MODELS[0], "gemini-2.5-flash");
  assert.ok(HOMEWORK_GEMINI_MODELS.includes("gemini-2.5-pro"));

  // 8. Test buildSolvedDocxFromText produces valid .docx with yellow-highlighted answers
  const builtDocx = await buildSolvedDocxFromText(
    "📌 Câu 1 [Dạng: Trắc nghiệm]\n✅ Đáp án chốt: B\n🔍 Phân tích: 1+1=2\n📝 Lời giải:\n• Bước 1: Tính tổng.\n💡 Lưu ý: Chọn B.",
    { sourceName: "de_thi.pdf" },
  );
  const builtZip = await JSZip.loadAsync(builtDocx);
  const builtXml = await builtZip.file("word/document.xml").async("string");
  assert.ok(builtXml.includes("BÀI GIẢI CHI TIẾT — de_thi.pdf"));
  assert.ok(builtXml.includes('<w:highlight w:val="yellow"/>'));
  assert.ok(builtXml.includes("Đáp án chốt: B"));

  // 9. Test LaTeX -> readable Unicode math conversion (no raw $...$, \frac, \vec, \text)
  const rawPhysics =
    "* Phương trình: $\\vec{F} + \\sum \\vec{F}_{\\text{ms}} = m_{\\text{hệ}} \\vec{a}$.\n" +
    "* Do $v_0 = 0$: $\\Delta s = \\frac{1}{2} a_{\\text{tương đối}} \\cdot t^2 \\implies t = \\sqrt{\\frac{2L}{a_M - a_m}}$.\n" +
    "$$a_M = \\frac{F}{M} = \\frac{20}{8} = 2,5\\text{ m/s}^2$$";
  const converted = latexToReadableText(rawPhysics);
  assert.ok(!converted.includes("$"), `Should strip $, got: ${converted}`);
  assert.ok(!converted.includes("\\frac"), `Should convert \\frac, got: ${converted}`);
  assert.ok(!converted.includes("\\vec"), `Should convert \\vec, got: ${converted}`);
  assert.ok(!converted.includes("\\text"), `Should convert \\text, got: ${converted}`);
  assert.ok(converted.includes("1/2"), `Expected 1/2, got: ${converted}`);
  assert.ok(converted.includes("t²"), `Expected t², got: ${converted}`);
  assert.ok(converted.includes("⇒"), `Expected ⇒, got: ${converted}`);
  assert.ok(converted.includes("√("), `Expected √(, got: ${converted}`);
  assert.ok(converted.includes("2,5 m/s²"), `Expected 2,5 m/s², got: ${converted}`);

  // 10. Test native Word subscript/superscript runs (a_M = (F - f_ms1 - f_ms2)/M)
  const subRuns = buildFormattedRuns("a_M = (F - f_ms1 - f_ms2)/M + t^n");
  assert.ok(!subRuns.includes("_"), `Should not contain raw underscore, got: ${subRuns}`);
  assert.ok(!subRuns.includes("^"), `Should not contain raw caret, got: ${subRuns}`);
  assert.ok(subRuns.includes('<w:vertAlign w:val="subscript"/></w:rPr><w:t>M</w:t>'));
  assert.ok(subRuns.includes('<w:vertAlign w:val="subscript"/></w:rPr><w:t>ms1</w:t>'));
  assert.ok(subRuns.includes('<w:vertAlign w:val="subscript"/></w:rPr><w:t>ms2</w:t>'));
  assert.ok(subRuns.includes('<w:vertAlign w:val="superscript"/></w:rPr><w:t>n</w:t>'));

  // 11. Test all LaTeX math functions & environments
  const fnLatex =
    "$\\sin^2 x + \\cos^2 x = 1$, $\\log_2(8) = 3$, $\\binom{5}{2} = 10$, $x \\in \\mathbb{R}$, $\\begin{cases} x + y = 3 \\\\ x - y = 1 \\end{cases}$, $\\text{H}_2 + \\text{O}_2 \\xrightarrow{t^\\circ} \\text{H}_2\\text{O}$";
  const fnConverted = latexToReadableText(fnLatex);
  assert.ok(!fnConverted.includes("\\"), `No raw backslashes should remain, got: ${fnConverted}`);
  assert.ok(fnConverted.includes("sin² x + cos² x = 1"));
  assert.ok(fnConverted.includes("log₂(8) = 3"));
  assert.ok(fnConverted.includes("C(5, 2) = 10"));
  assert.ok(fnConverted.includes("x ∈ ℝ"));
  assert.ok(fnConverted.includes("x + y = 3 ; x - y = 1"));
  assert.ok(fnConverted.includes("→(t°)"));
}

console.log("ALL GIAIBAITAP TESTS PASSED!");

// Which lines of a found piece are marked when a source is opened.
import test from "node:test";
import assert from "node:assert/strict";
import { fitting, joined, marks, units } from "../app/ui/lines.ts";
import { cut } from "../app/src/rooms/files/shelves.ts";

const marked = (text: string, q: string, a: string, n = 1) => fitting(text, q, a, n).map((s) => text.slice(s.from, s.to));
const LEASE = `6. Ending the agreement

6.1 The tenant may end this agreement
by giving two months written notice.

6.2 The landlord may end this
agreement by giving three months
written notice.

6.3 Notice is counted from the first
day of the month after it was given.`;
const WASHER = `# Washing machine

## Programs
Cotton takes 2 hours and 40 minutes at 60 degrees. Wool takes 45 minutes at 30 degrees. Quick takes 30 minutes for up to 2 kilos.

## Error lamps
E1 means that no water comes in. Open the tap and clean the small sieve in the hose. E2 means that the water does not leave. Clean the filter behind the small door at the bottom right, and put a flat bowl under it first. E3 means that the door is not shut.

## Guarantee
The guarantee is two years from the day of purchase. Keep the bill. The motor has a guarantee of ten years.`;

test("the one line that holds the answer is marked, whole, over the line breaks of a PDF", () => {
  assert.deepEqual(marked(LEASE, "How much notice do I have to give?", "You have to give **two months** of written notice [1]."), ["6.1 The tenant may end this agreement\nby giving two months written notice."]);
  assert.deepEqual(marked(LEASE, "How much notice does the landlord give me?", "The landlord must give you 3 months written notice. [1]"), ["6.2 The landlord may end this\nagreement by giving three months\nwritten notice."]);
});

test("a sentence inside a paragraph is found, and the step that belongs to it", () => {
  assert.deepEqual(marked(WASHER, "How long does the wool program take?", "The wool program takes 45 minutes.\n\n* Cotton: 2 hours 40 minutes\n* Quick: 30 minutes"), ["Wool takes 45 minutes at 30 degrees."]);
  assert.deepEqual(marked(WASHER, "It shows E2. What do I do?", "E2 means the water does not leave. Clean the filter behind the small door at the bottom right. Put a flat bowl under it first [1]."), ["E2 means that the water does not leave. Clean the filter behind the small door at the bottom right, and put a flat bowl under it first."]);
});

test("a short answer is read together with its question", () => {
  assert.deepEqual(marked(WASHER, "How many years of guarantee does the motor have?", "Ten years. [1]"), ["The motor has a guarantee of ten years."]);
});

test("a line that only repeats the question is not the answer, a list is marked whole, a number leads to its row", () => {
  const help = "6. If something is wrong\n\nWater stays in the bottom. Look for food or glass in the drain.\n\nWhite marks on glasses. Top up the salt and the rinse aid.";
  assert.deepEqual(marked(help, "There are white marks on my glasses. What do I do?", "The white marks on the glasses are minerals. Add salt and rinse aid [1]."), ["White marks on glasses. Top up the salt and the rinse aid."]);
  const never = "Three things, on purpose\n\n1. Nothing sexual that involves a person under 18.\n2. No sexual or nude pictures of real people.\n3. No help with building weapons, explosives or poisons.\n\nNothing is reported to anybody.\nThere are no other filters, and every other question gets an answer without a lecture.\nThe check is small and runs on an ordinary computer.";
  assert.deepEqual(marked(never, "What does it refuse?", "It refuses three things.\n* Nothing sexual that involves a person under 18.\n* No sexual or nude pictures of real people.\n* No help with building weapons, explosives or poisons [1]."), [never.split("\n").slice(2, 5).join("\n")]);
  const bill = "Electricity bill\nBill for March 2025\nMeter reading 1 March 14,206 kWh\nMeter reading 31 March 14,498 kWh\nUsed 292 kWh\n292 kWh at 0.21 dollars 61.32 dollars\nFixed charge 9.00 dollars\nTotal 70.32 dollars\nPlease pay by 20 April 2025.";
  assert.deepEqual(marked(bill, "What is the total of the electricity bill?", "The total is 70.32 dollars [1]."), ["Total 70.32 dollars"]);
  assert.ok(!marked(bill, "How much was the electricity bill in March?", "The electricity bill for March 2025 was 70.32 dollars [1].").some((x) => /2025|Electricity/.test(x)));
});

test("the number in the first sentence of the answer decides, written as a word or not", () => {
  const cover = "Theft from the cellar is covered up to 1,500. A bicycle is covered up to 800 when it was locked. You pay the first 150 of every damage yourself. Money is paid within thirty days after all papers have arrived. Send photos and bills.";
  assert.deepEqual(marked(cover, "My locked bicycle was stolen from the cellar. How much do I get?", "You get 800. Theft from the cellar is covered up to 1,500. A bicycle is covered up to 800 when it was locked [1]."), ["A bicycle is covered up to 800 when it was locked."]);
  assert.deepEqual(marked(cover, "When does the insurance pay the money?", "It pays the money within 30 days after all papers have arrived. You pay the first 150 of every damage yourself [1]."), ["Money is paid within thirty days after all papers have arrived."]);
  // the same words with another number are the row of something else
  assert.deepEqual(marked("The permit costs 20 dollars a month and is paid together with the rent. Put it behind the windscreen. Visitors use space 12.", "When do I pay the rent?", "The rent is paid on the first day of the month. The rent is 950 dollars a month."), []);
});

test("no line is marked when none clearly fits", () => {
  for (const [q, a] of [
    ["What is the phone number of the landlord?", "The phone number of the landlord is not mentioned in the files. The tenant may end this agreement by giving notice [1]."],
    ["What colour is the door?", "The door is green [1]."], ["How much is the rent?", "The rent is 950 dollars a month [1]."],
    ["How much notice do I have to give?", "You have to give five weeks of notice [1]."], ["Wer zahlt das?", "Das bezahlt der Vermieter [1]."], ["Hello", ""], ["", "[1]"],
  ]) assert.deepEqual(marked(LEASE, q, a), [], a);
  // the sentence was taken from another page, by number
  assert.deepEqual(marked(LEASE, "What about the dog?", "The tenant may end this agreement by giving two months written notice [2].\nDogs are fine [1]."), []);
  // everything fits a little
  assert.deepEqual(marked("Red paint 10\nBlue paint 10\nGreen paint 10\nWhite paint 10\nBlack paint 10", "What does paint cost?", "Paint costs 10 [1]."), []);
});

test("rows of a table, numbers with separators, other languages and headings", () => {
  const table = "Month: January | Electricity: 84.5 | Paid on: 2024-01-15\nMonth: February | Electricity: 91 | Paid on: 2024-02-15\nMonth: March | Electricity: 1,204.00 | Paid on: 2024-03-15";
  assert.deepEqual(marked(table, "What did electricity cost in March?", "Electricity cost 1204 in March [1]."), [table.split("\n")[2]]);
  const german = "Kündigung\nDer Mieter kann den Vertrag mit einer Frist von 3 Monaten kündigen. Die Kaution beträgt 1.900 Euro. Haustiere sind erlaubt.";
  assert.deepEqual(marked(german, "Wie hoch ist die Kaution?", "Die Kaution beträgt 1900 Euro [1]."), ["Die Kaution beträgt 1.900 Euro."]);
  const l = "5. Repairs\nSmall repairs are paid by the tenant.\nEverything else is paid by the landlord.";
  assert.deepEqual(marked(l, "Who pays small repairs?", "The tenant pays for small repairs [1]."), ["Small repairs are paid by the tenant."]);
});

test("sentences are not cut at names, numbers and abbreviations", () => {
  const t = "4. Deposit. The deposit is 1,900 dollars. It was paid by A. Sample, Flat No. 12, on 1 March. Dr. Example signed for it.";
  assert.deepEqual(units(t).map((u) => t.slice(u.from, u.to)), ["4. Deposit. The deposit is 1,900 dollars.", "It was paid by A. Sample, Flat No. 12, on 1 March.", "Dr. Example signed for it."]);
});

test("a long file is put together again and the marks stand at the right place in it", () => {
  const text = Array.from({ length: 90 }, (_, i) => `Shelf ${i + 1} holds the letters of the year ${1900 + i}.${i % 7 === 6 ? "\n\n" : " "}`).join("").trim();
  const pieces = cut([{ page: 1, spot: "", text }]).map((p, i) => ({ id: i + 1, page: 1, text: p.text }));
  assert.ok(pieces.length > 3);
  for (const p of pieces) {
    const [b, ...more] = joined(pieces, p.id);
    assert.equal(more.length, 0); assert.equal(b.text, text); assert.equal(b.text.slice(b.hit!.from, b.hit!.to), p.text);
    const year = p.text.match(/year (\d+)/g)!.at(-1)!.slice(5), from = { question: "Where are the letters?", answer: `The letters of the year ${year} are on shelf ${+year - 1899} [1].`, n: 1 };
    assert.deepEqual(marks(b.text, b.hit!, from).map((s) => b.text.slice(s.from, s.to)), [`Shelf ${+year - 1899} holds the letters of the year ${year}.`]);
    assert.deepEqual(marks(b.text, b.hit!, { ...from, answer: "I like green tea." }), [b.hit]);
    assert.deepEqual(marks(b.text, b.hit!), [b.hit]);
  }
  // pages stay apart, and so do parts of a page that do not overlap
  assert.deepEqual(joined([{ id: 1, page: 1, text: "One." }, { id: 2, page: 2, text: "Two." }, { id: 3, page: 2, text: "Three." }], 3).map((b) => [b.page, b.text, b.hit]), [[1, "One.", undefined], [2, "Two.", undefined], [2, "Three.", { from: 0, to: 6 }]]);
});

test("a huge page takes no time", () => {
  const text = "The quick brown fox pays 3 dollars. ".repeat(40_000), t = performance.now();
  marks(text, { from: 700_000, to: 701_000 }, { question: "Who pays?", answer: "The fox pays 3 dollars. ".repeat(300), n: 1 });
  assert.ok(performance.now() - t < 1000);
});

test("an answer that tells a whole section still marks the line each numbered sentence came from", () => {
  const all = LEASE + "\n\n6.4 Notice may be given by letter or\nby email.";
  const q = "How early do I have to give notice if I want to move out?";
  const a = "You need to give two months' written notice before your move-out date, as stated in your rental agreement [1]. The notice is counted from the first day of the month after you give it. You can give it by letter or by email.";
  assert.deepEqual(marked(all, q, a), ["6.1 The tenant may end this agreement\nby giving two months written notice."]);
});

test("when the line of the first numbered sentence is not found, the side points are not marked alone", () => {
  const letter = "Your home insurance for Flat 2, 12 Sample Street runs out on 30 April 2025.\nWhat it covers\nYour belongings are covered up to 30,000 dollars against fire, theft and water damage.\nBicycles are covered up to 800 dollars when they are locked.\nWhat you pay yourself\nFor each claim you pay the first 150 dollars yourself.\nFor water damage from a machine that is older than ten years you pay the first 300 dollars.\nIf something happens\nTell us within 14 days.\nKeep the damaged things and take pictures of them.";
  const a = "You pay the first 150 dollars yourself because your home insurance covers belongings up to 30,000 dollars against water damage [1]. Since the leak likely damaged items inside the dishwasher, check if those items are covered under your policy's specific terms for appliance-related water damage. If the damaged goods were in a machine older than ten years, your self-payable amount increases to 300 dollars instead [1]. Tell your insurer within 14 days and keep the wet items with photos as proof [1].";
  assert.deepEqual(marked(letter, "The dishwasher leaked and my things are wet. What do I pay myself?", a), []);
});

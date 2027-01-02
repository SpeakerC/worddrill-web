/**
 * Extracts WordDrill Next lexicon data from Android's deduplicated SQLite asset
 * (`worddrill-v2/app/src/main/assets/next/next_lexicon.db.gzbin`) into lazy-loadable
 * JSON files under `public/data/next/`, preserving every `orig_word_id`, `orig_sense_id`,
 * and `orig_phrase_id` so Web and Android cloud sync `nextData` match identically.
 *
 * Usage:
 *   node scripts/build-next-data.mjs [path-to-next_lexicon.db.gzbin]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const defaultSrc = path.resolve(
  repoRoot,
  '..',
  'worddrill-v2',
  'app',
  'src',
  'main',
  'assets',
  'next',
  'next_lexicon.db.gzbin',
);
const srcPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultSrc;
const outDir = path.join(repoRoot, 'public', 'data', 'next');

if (!fs.existsSync(srcPath)) {
  console.error(`Source lexicon not found: ${srcPath}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const tmpDbPath = path.join(os.tmpdir(), `wd-next-lexicon-${process.pid}.db`);
const rawGz = fs.readFileSync(srcPath);
const rawDb = zlib.gunzipSync(rawGz);
fs.writeFileSync(tmpDbPath, rawDb);

const db = new DatabaseSync(tmpDbPath, { readOnly: true });

try {
  // Global deduplicated CEFR counts (matching Android NextRepository.readGlobalCefrCounts).
  const cefrCounts = { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0, C2: 0 };
  for (const row of db.prepare('SELECT cefr_level, COUNT(*) AS cnt FROM lexicon_words GROUP BY cefr_level').all()) {
    const code = String(row.cefr_level ?? '').trim().toUpperCase();
    if (code in cefrCounts) cefrCounts[code] += Number(row.cnt);
  }

  const meta = {
    version: 2,
    cefrCounts,
    totalUniqueWords: db.prepare('SELECT COUNT(*) AS cnt FROM lexicon_words').get().cnt,
    books: {},
  };

  const wordStmt = db.prepare(`
    SELECT bw.orig_word_id, lw.lemma_id, lw.word, lw.phonetic_us, lw.phonetic_uk,
           lw.forms, lw.cefr_level, lw.frequency_band
    FROM book_words bw
    JOIN lexicon_words lw ON lw.id = bw.lexicon_word_id
    WHERE bw.book_id = ?
    ORDER BY bw.sort_order
  `);

  const senseStmt = db.prepare(`
    SELECT bs.orig_word_id, bs.orig_sense_id, ls.pos, ls.sense_type, ls.def_en,
           ls.def_zh, ls.not_definable, ls.usage_note, ls.examples
    FROM book_senses bs
    JOIN lexicon_senses ls ON ls.id = bs.lexicon_sense_id
    WHERE bs.book_id = ?
    ORDER BY bs.orig_word_id, bs.sort_order
  `);

  const phraseStmt = db.prepare(`
    SELECT bp.orig_word_id, bp.orig_phrase_id, lp.phrase_en, lp.def_en, lp.def_zh,
           lp.ex_en, lp.ex_zh
    FROM book_phrases bp
    JOIN lexicon_phrases lp ON lp.id = bp.lexicon_phrase_id
    WHERE bp.book_id = ?
    ORDER BY bp.orig_word_id, bp.sort_order
  `);

  const bookIds = ['gaokao_3500', 'cet4'];

  for (const bookId of bookIds) {
    const wordRows = wordStmt.all(bookId);
    const sensesByWord = new Map();
    let senseCount = 0;
    for (const s of senseStmt.all(bookId)) {
      const sid = s.orig_sense_id;
      let examples = [];
      if (s.examples) {
        try {
          const parsed = JSON.parse(s.examples);
          examples = parsed.map((pair) => [
            String(pair[0] ?? '').trim(),
            String(pair[1] ?? '').trim(),
          ]);
        } catch {
          examples = [];
        }
      }
      const list = sensesByWord.get(s.orig_word_id) ?? [];
      // Compact positional tuple:
      // [id, pos, senseType, defEn|null, defZh, notDefinable(0|1), usageNote, [[en, zh], ...]]
      list.push([
        sid,
        s.pos ?? '',
        s.sense_type ?? '',
        s.def_en === null || s.def_en === undefined ? null : String(s.def_en).trim(),
        s.def_zh ?? '',
        s.not_definable ? 1 : 0,
        s.usage_note ?? '',
        examples,
      ]);
      sensesByWord.set(s.orig_word_id, list);
      senseCount++;
    }

    const phrasesByWord = new Map();
    let phraseCount = 0;
    for (const p of phraseStmt.all(bookId)) {
      const list = phrasesByWord.get(p.orig_word_id) ?? [];
      // Compact positional tuple: [id, en, defEn, defZh, exEn, exZh]
      list.push([
        p.orig_phrase_id,
        p.phrase_en ?? '',
        p.def_en ?? '',
        p.def_zh ?? '',
        p.ex_en ?? '',
        p.ex_zh ?? '',
      ]);
      phrasesByWord.set(p.orig_word_id, list);
      phraseCount++;
    }

    // Compact word tuple:
    // [id, lemmaId, word, phoneticUs, phoneticUk, forms[], cefr, freqBand, senses[], phrases[]]
    const words = wordRows.map((w) => {
      const forms = w.forms
        ? String(w.forms).split('\u001f').filter((f) => f.length > 0)
        : [];
      return [
        w.orig_word_id,
        w.lemma_id ?? '',
        w.word,
        w.phonetic_us ?? '',
        w.phonetic_uk ?? '',
        forms,
        w.cefr_level ?? '',
        Number(w.frequency_band ?? 0),
        sensesByWord.get(w.orig_word_id) ?? [],
        phrasesByWord.get(w.orig_word_id) ?? [],
      ];
    });

    const json = JSON.stringify({ format: 'wd-next-v2', bookId, words });
    const outFile = path.join(outDir, `${bookId}.json`);
    fs.writeFileSync(outFile, json, 'utf8');
    const gzSize = zlib.gzipSync(Buffer.from(json, 'utf8')).length;
    meta.books[bookId] = {
      words: words.length,
      senses: senseCount,
      phrases: phraseCount,
      bytes: Buffer.byteLength(json, 'utf8'),
      gzipBytes: gzSize,
    };
    console.log(
      `[next-data] ${bookId}: ${words.length} words, ${senseCount} senses, ${phraseCount} phrases -> ${(Buffer.byteLength(json) / 1048576).toFixed(2)} MB raw / ${(gzSize / 1048576).toFixed(2)} MB gzip`,
    );
  }

  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta), 'utf8');
  console.log('[next-data] meta.json:', JSON.stringify(meta));
} finally {
  db.close();
  try {
    fs.unlinkSync(tmpDbPath);
  } catch {
    /* ignore */
  }
}

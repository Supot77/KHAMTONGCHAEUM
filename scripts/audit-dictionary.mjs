import nextEnv from '@next/env';
import pg from 'pg';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { auditDictionaryRows, summarizeAudit } from '../lib/dictionary-audit.ts';
import { ANALYSIS_POLICY } from '../lib/word-analysis.ts';
import { createProvider } from '../lib/gemini.ts';
import { postgresPlaceholders } from '../lib/sql-store.ts';

nextEnv.loadEnvConfig(process.cwd());

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const reanalyze = args.includes('--reanalyze');
const forceSqlite = args.includes('--sqlite');
const asJson = args.includes('--json');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice(8)) : 0;
const reanalyzeLimitArg = args.find((a) => a.startsWith('--reanalyze-limit='));
const reanalyzeLimit = reanalyzeLimitArg ? Number(reanalyzeLimitArg.slice(18)) : 50;

const connString =
  !forceSqlite &&
  (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL);

async function openDb() {
  if (connString) {
    const client = new pg.Client({
      connectionString: connString,
      connectionTimeoutMillis: 15000,
    });
    await client.connect();
    return {
      target: 'postgres',
      exec: async (q, p = []) => (await client.query(postgresPlaceholders(q), p)).rows,
      tx: async (work) => {
        await client.query('BEGIN');
        try {
          const val = await work(async (q, p = []) =>
            (await client.query(postgresPlaceholders(q), p)).rows
          );
          await client.query('COMMIT');
          return val;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      },
      close: async () => client.end(),
    };
  }

  const sqlitePath = join(process.cwd(), '.data', 'game.sqlite');
  if (!existsSync(sqlitePath)) {
    throw new Error(`No DATABASE_URL configured and local SQLite not found at ${sqlitePath}`);
  }
  const db = new DatabaseSync(sqlitePath);
  const raw = async (q, p = []) => db.prepare(q).all(...p);
  return {
    target: 'sqlite',
    exec: raw,
    tx: async (work) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const val = await work(raw);
        db.exec('COMMIT');
        return val;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    close: async () => db.close(),
  };
}

const db = await openDb();
try {
  const sql = limit > 0
    ? `SELECT word, analysis, source, model, policy, updated_at FROM word_dictionary ORDER BY word LIMIT ${Math.floor(limit)}`
    : 'SELECT word, analysis, source, model, policy, updated_at FROM word_dictionary ORDER BY word';

  const rows = await db.exec(sql);
  const audited = await auditDictionaryRows(rows);
  const summary = summarizeAudit(audited);

  const repairs = audited
    .filter((e) => e.repair)
    .map((e) => ({
      word: e.word,
      source: e.repair.source,
      before: e.repair.before,
      after: e.repair.after,
      reason: e.repair.reason,
      oldModel: e.model,
      oldPolicy: e.policy,
      oldUpdatedAt: e.updatedAt,
    }));

  const reanalyzedResults = [];
  if (reanalyze) {
    const provider = createProvider(process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL);
    if (!provider.configured) {
      throw new Error('GEMINI_API_KEY is required for --reanalyze');
    }
    const candidates = audited
      .filter((e) => e.needsModelReview)
      .slice(0, reanalyzeLimit);

    for (let i = 0; i < candidates.length; i += 10) {
      const batch = candidates.slice(i, i + 10);
      const batchWords = batch.map((b) => b.word);
      const modelOut = await provider.analyze(batchWords);
      for (const item of batch) {
        const nextAnalysis = modelOut[item.word];
        if (!nextAnalysis) continue;
        reanalyzedResults.push({
          word: item.word,
          source: `model-reanalyze:${provider.model}`,
          before: rows.find((r) => r.word === item.word)?.analysis ?? '',
          after: nextAnalysis,
          reason: `ตรวจใหม่ด้วย ${provider.model} + sound-unit aligner`,
          oldModel: item.model,
          oldPolicy: item.policy,
          oldUpdatedAt: item.updatedAt,
        });
      }
    }
  }

  let appliedCount = 0;
  const allUpdates = [...repairs, ...reanalyzedResults];

  if (apply && allUpdates.length > 0) {
    const now = Date.now();
    await db.tx(async (exec) => {
      for (const item of allUpdates) {
        const updated = await exec(
          `UPDATE word_dictionary
           SET analysis = ?, source = 'model', model = ?, policy = ?, updated_at = ?
           WHERE word = ? AND source != 'players'
           RETURNING word, analysis, source, model, policy, updated_at`,
          [JSON.stringify(item.after), item.source, ANALYSIS_POLICY, now, item.word]
        );
        if (updated.length === 1) {
          appliedCount++;
          await exec(
            `INSERT INTO word_analysis_history (id, word, analysis, source, model, policy, updated_at, metadata)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              item.word,
              JSON.stringify(item.after),
              'model',
              item.source,
              ANALYSIS_POLICY,
              now,
              JSON.stringify({
                action: 'dictionary-audit-repair',
                reason: item.reason,
                beforeModel: item.oldModel,
                beforePolicy: item.oldPolicy,
                beforeUpdatedAt: item.oldUpdatedAt,
                beforeAnalysis: item.before,
              }),
            ]
          );
        }
      }
    });
  }

  const output = {
    target: db.target,
    mode: apply ? 'apply' : 'dry-run',
    summary,
    localRepairsCount: repairs.length,
    localRepairsSample: repairs.slice(0, 15).map((r) => ({
      word: r.word,
      source: r.source,
      syllables: r.after.syllables,
      category: r.after.category,
      reason: r.reason,
    })),
    reanalyzedCount: reanalyzedResults.length,
    reanalyzedSample: reanalyzedResults.slice(0, 15).map((r) => ({
      word: r.word,
      syllables: r.after.syllables,
      category: r.after.category,
    })),
    appliedCount,
  };

  if (asJson) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`Dictionary Audit (${output.target}, ${output.mode})`);
    console.log(`Total: ${summary.total} | Clean: ${summary.clean} | With issues: ${summary.withIssues} | Protected players: ${summary.protectedPlayers}`);
    console.log(`Local repairable: ${summary.localRepairable} | Needs model review: ${summary.needsModelReview}`);
    console.log('Issue breakdown:', summary.issueCounts);
    for (const [code, list] of Object.entries(summary.samples)) {
      if (list.length > 0) {
        console.log(`\n[${code}] (${summary.issueCounts[code]}):`);
        for (const s of list) console.log(`  - ${s.word}: ${s.detail}`);
      }
    }
    if (repairs.length > 0) {
      console.log(`\nLocal repair previews (${repairs.length}):`);
      for (const r of repairs.slice(0, 15)) {
        console.log(`  * ${r.word} [${r.source}] -> ${JSON.stringify(r.after.syllables)} (${r.after.category}/${r.after.nounType})`);
      }
    }
    if (reanalyzedResults.length > 0) {
      console.log(`\nGemini re-analyzed previews (${reanalyzedResults.length}):`);
      for (const r of reanalyzedResults.slice(0, 15)) {
        console.log(`  * ${r.word} -> ${JSON.stringify(r.after.syllables)} (${r.after.category}/${r.after.nounType})`);
      }
    }
    if (apply) {
      console.log(`\nApplied updates: ${appliedCount}`);
    } else if (summary.localRepairable > 0 || summary.needsModelReview > 0) {
      console.log('\nDry-run only. Re-run with --apply (and optionally --reanalyze) to persist repairs.');
    }
  }
} finally {
  await db.close();
}

import {DatabaseSync} from 'node:sqlite';
import {createHmac} from 'node:crypto';

// This journal requires a persistent filesystem shared by every potential
// writer. Never use Render's ephemeral filesystem as a live booking journal.
export class BookingJournal {
 constructor(filename,secret) {
  if(!filename || !secret) throw Error('journal_configuration_required');
  this.db=new DatabaseSync(filename);this.secret=secret;
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS attempts (key_hash TEXT PRIMARY KEY, group_hash TEXT NOT NULL, fingerprint TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('in_progress','not_submitted','outcome_unknown','confirmed')),
    evidence TEXT, updated_at TEXT NOT NULL);
   CREATE UNIQUE INDEX IF NOT EXISTS attempts_fingerprint_active ON attempts(fingerprint) WHERE state != 'not_submitted';
   CREATE UNIQUE INDEX IF NOT EXISTS attempts_group_active ON attempts(group_hash) WHERE state != 'not_submitted';`);
 }
 hash(key){return createHmac('sha256',this.secret).update(key).digest('hex');}
 begin(key,fingerprint,operationId) {
  if(typeof key!=='string'||key.length<16||key.length>200||typeof operationId!=='string'||operationId.length<16||operationId.length>200||!/^[a-f0-9]{64}$/.test(fingerprint||'')) throw Error('invalid_booking_key');
  const hash=this.hash('key:'+key), group=this.hash('group:'+operationId), now=new Date().toISOString();this.db.exec('BEGIN IMMEDIATE');
  try {
   const existing=this.db.prepare('SELECT fingerprint,group_hash,state,evidence FROM attempts WHERE key_hash=?').get(hash);
   if(existing){this.db.exec('COMMIT');if(existing.fingerprint!==fingerprint||existing.group_hash!==group)return {decision:'conflict'};return {decision:'existing',state:existing.state,evidence:existing.evidence||null};}
   const same=this.db.prepare("SELECT state,evidence FROM attempts WHERE fingerprint=? AND state != 'not_submitted'").get(fingerprint);
   if(same){this.db.exec('COMMIT');return {decision:'existing',state:same.state,evidence:same.evidence||null};}
   const prior=this.db.prepare("SELECT state,evidence FROM attempts WHERE group_hash=? AND state != 'not_submitted'").get(group);
   if(prior){this.db.exec('COMMIT');return {decision:'existing',state:prior.state,evidence:prior.evidence||null};}
   this.db.prepare('INSERT INTO attempts(key_hash,group_hash,fingerprint,state,updated_at) VALUES(?,?,?,?,?)').run(hash,group,fingerprint,'in_progress',now);
   this.db.exec('COMMIT');return {decision:'started'};
  } catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 finish(key,state,evidence=null) {
  if(!['not_submitted','outcome_unknown','confirmed'].includes(state)) throw Error('invalid_journal_transition');
  if(state==='confirmed' && (typeof evidence!=='string'||!evidence.trim()||evidence.length>200)) throw Error('confirmation_evidence_required');
  if(state!=='confirmed' && evidence!==null) throw Error('unexpected_evidence');
  const result=this.db.prepare("UPDATE attempts SET state=?,evidence=?,updated_at=? WHERE key_hash=? AND state='in_progress'").run(state,evidence,new Date().toISOString(),this.hash('key:'+key));
  if(result.changes!==1)throw Error('invalid_journal_transition');
 }
 // Reconciliation requires real independent scheduler evidence, supplied by a
 // future verified integration. Unknown attempts cannot be blindly retried.
 confirmReconciled(key,evidence) {
  if(typeof evidence!=='string'||!evidence.trim()||evidence.length>200) throw Error('confirmation_evidence_required');
  const result=this.db.prepare("UPDATE attempts SET state='confirmed',evidence=?,updated_at=? WHERE key_hash=? AND state='outcome_unknown'").run(evidence,new Date().toISOString(),this.hash('key:'+key));
  if(result.changes!==1)throw Error('invalid_journal_transition');
 }
 close(){this.db.close();}
}

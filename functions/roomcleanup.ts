import { Pool } from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { handleRoomCleanup } from '../lib/cleanup-handler.ts';
import { observePoolErrors } from '../lib/pool-errors.ts';
import { postgresPlaceholders } from '../lib/sql-store.ts';
import {
  DELETE_EXPIRED_ROOMS_SQL,
  DELETE_EXPIRED_LIMITS_SQL,
  DELETE_ORPHAN_PRESENCE_SQL,
  DELETE_ORPHAN_META_SQL,
  ROOM_IDLE_MS,
} from '../lib/room-lifecycle.ts';
let pool:Pool|undefined;
export default {
  async fetch(request:Request){
    return handleRoomCleanup(request,async()=>{
      if(!pool){
        if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is required');
        pool=new Pool({connectionString:process.env.DATABASE_URL,max:2,idleTimeoutMillis:5000,connectionTimeoutMillis:10000});
        observePoolErrors(pool);
        attachDatabasePool(pool);
      }
      const now=Date.now();
      const cutoff=now-ROOM_IDLE_MS;
      const result=await pool.query(postgresPlaceholders(DELETE_EXPIRED_ROOMS_SQL),[cutoff,cutoff]);
      try{
        await pool.query(postgresPlaceholders(DELETE_ORPHAN_PRESENCE_SQL));
        await pool.query(postgresPlaceholders(DELETE_ORPHAN_META_SQL));
        await pool.query(postgresPlaceholders(DELETE_EXPIRED_LIMITS_SQL),[now]);
      }catch{/* optional helper tables during rolling deploys */}
      return result.rowCount??0;
    });
  }
};

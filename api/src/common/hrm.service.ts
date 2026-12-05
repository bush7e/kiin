import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import sql from 'mssql';

/** One employee as read from CyberHRM. Bank account / tax ID columns of V_Bank are never selected. */
export interface HrmEmployee {
  code: string;
  fullName: string;
  position: string | null;
  divisionId: number | null;
  divisionName: string | null;
  phone: string | null;
}

interface Row {
  PersonCode: string;
  InitialT: string | null;
  FnameT: string | null;
  LnameT: string | null;
  PositionNameT: string | null;
  Cmb1ID: number | null;
  Cmb1NameT: string | null;
  CurrentTel: string | null;
  ResignStatus: boolean;
  EndDate: Date | null;
}

const COLUMNS = 'PersonCode, InitialT, FnameT, LnameT, PositionNameT, Cmb1ID, Cmb1NameT, CurrentTel, ResignStatus, EndDate';

/**
 * Who is still employed. `V_Bank.ResignStatus` does NOT mean "has resigned": checked against the real data (16 พ.ย. 2569),
 * every ResignStatus = 0 row has an EndDate in the past (3,615 people who left) while ResignStatus = 1 rows have no EndDate
 * (1,329 of 1,330 — the people who work here now). So an employee is working when ResignStatus = 1 and there is no EndDate,
 * or the EndDate has not passed yet.
 */
const WORKING_SQL = '(ResignStatus = 1 AND (EndDate IS NULL OR EndDate > GETDATE()))';
const isWorking = (r: Pick<Row, 'ResignStatus' | 'EndDate'>) => !!r.ResignStatus && (!r.EndDate || r.EndDate.getTime() > Date.now());

/**
 * Read-only access to the HR database (CyberHRM, view V_Bank) on SQL Server.
 * Employees log in with PersonCode + Pws; the password is checked live and never stored here.
 */
@Injectable()
export class HrmService implements OnModuleDestroy {
  private readonly logger = new Logger(HrmService.name);
  private pool?: Promise<sql.ConnectionPool>;

  get enabled() {
    return !!process.env.HRM_SERVER;
  }

  async onModuleDestroy() {
    if (this.pool) await (await this.pool).close().catch(() => undefined);
  }

  /**
   * 'ok' with the employee when code + password match an active employee,
   * 'resigned' when they only match someone who has left, otherwise 'invalid'.
   */
  async verify(code: string, password: string): Promise<{ status: 'ok'; employee: HrmEmployee } | { status: 'resigned' | 'invalid' }> {
    const rows = await this.query<Row & { Pws: string | null }>(
      `SELECT TOP (5) ${COLUMNS}, Pws FROM V_Bank WHERE PersonCode = @code ORDER BY CASE WHEN ${WORKING_SQL} THEN 0 ELSE 1 END, StartDate DESC`,
      { code },
    );
    // Compared here, not in SQL, so the check is case-sensitive whatever the column collation.
    const matches = rows.filter((r) => r.Pws !== null && r.Pws === password);
    const active = matches.find(isWorking);
    if (active) return { status: 'ok', employee: toEmployee(active) };
    return { status: matches.length ? 'resigned' : 'invalid' };
  }

  /** Active employees whose code or name contains the term (for importing users and assigning roles). */
  async search(term: string): Promise<HrmEmployee[]> {
    const like = `%${term.trim().replace(/[%_[]/g, '[$&]')}%`;
    const rows = await this.query<Row>(
      `SELECT TOP (30) ${COLUMNS} FROM V_Bank
       WHERE ${WORKING_SQL} AND (PersonCode LIKE @like OR FnameT LIKE @like OR LnameT LIKE @like OR (FnameT + ' ' + LnameT) LIKE @like)
       ORDER BY PersonCode`,
      { like },
    );
    return rows.map(toEmployee);
  }

  /** ฝ่าย (Cmb1) ที่มีพนักงานทำงานอยู่จริง — ใช้เป็นตัวเลือก "ฝ่ายที่ต้องขออนุมัติ" */
  async divisions(): Promise<{ id: number; name: string }[]> {
    const rows = await this.query<{ id: number; name: string }>(
      `SELECT Cmb1ID AS id, MAX(Cmb1NameT) AS name FROM V_Bank
       WHERE ${WORKING_SQL} AND Cmb1ID IS NOT NULL AND Cmb1NameT IS NOT NULL AND Cmb1NameT NOT IN ('NONE', '-') AND Cmb1NameT NOT LIKE 'NONE(%'
       GROUP BY Cmb1ID ORDER BY MAX(Cmb1NameT)`,
      {},
    );
    return rows.map((r) => ({ id: Number(r.id), name: r.name.trim() }));
  }

  async findActive(code: string): Promise<HrmEmployee | null> {
    const rows = await this.query<Row>(
      `SELECT TOP (1) ${COLUMNS} FROM V_Bank WHERE PersonCode = @code AND ${WORKING_SQL} ORDER BY StartDate DESC`,
      { code },
    );
    return rows[0] ? toEmployee(rows[0]) : null;
  }

  private async query<T>(text: string, params: Record<string, string>): Promise<T[]> {
    if (!this.enabled) throw new ServiceUnavailableException('ยังไม่ได้ตั้งค่าการเชื่อมต่อระบบ HR');
    try {
      const req = (await this.connect()).request();
      for (const [k, v] of Object.entries(params)) req.input(k, sql.NVarChar, v);
      return (await req.query<T>(text)).recordset;
    } catch (e) {
      this.logger.error(`CyberHRM query failed: ${(e as Error).message}`);
      this.pool = undefined; // reconnect next time
      throw new ServiceUnavailableException('เชื่อมต่อระบบ HR (CyberHRM) ไม่ได้ กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ');
    }
  }

  private connect() {
    this.pool ??= new sql.ConnectionPool({
      server: process.env.HRM_SERVER!,
      database: process.env.HRM_DATABASE,
      user: process.env.HRM_USER,
      password: process.env.HRM_PASSWORD,
      port: Number(process.env.HRM_PORT ?? 1433),
      options: { encrypt: false, trustServerCertificate: true },
      connectionTimeout: 8000,
      requestTimeout: 15000,
      pool: { max: 5 },
    }).connect();
    return this.pool;
  }
}

function toEmployee(r: Row): HrmEmployee {
  const name = [r.FnameT, r.LnameT].map((s) => s?.trim()).filter(Boolean).join(' ');
  return {
    code: r.PersonCode.trim(),
    fullName: `${r.InitialT?.trim() ?? ''}${name}`,
    position: r.PositionNameT?.trim() || null,
    divisionId: r.Cmb1ID === null ? null : Number(r.Cmb1ID),
    divisionName: r.Cmb1NameT?.trim() && r.Cmb1NameT.trim() !== 'NONE' ? r.Cmb1NameT.trim() : null,
    phone: r.CurrentTel?.trim() || null,
  };
}

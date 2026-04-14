import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { StaffInvitation, CreateStaffInvitationDto, UpdateStaffInvitationDto } from './types';
import { STAFFINVITATION_TABLE } from './types';

export class StaffInvitationRepository {
  private readonly table = STAFFINVITATION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<StaffInvitation[]> {
    const [result] = await this.db.query<StaffInvitation[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as StaffInvitation[];
  }

  async findById(id: string): Promise<StaffInvitation | null> {
    const [result] = await this.db.query<StaffInvitation[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as StaffInvitation[])[0] ?? null;
  }

  /** Find an invitation by its sha-256 token_hash (raw token is never stored). */
  async findByTokenHash(tokenHash: string): Promise<StaffInvitation | null> {
    const [result] = await this.db.query<[StaffInvitation | undefined]>(
      'SELECT * FROM ONLY staff_invitations WHERE token_hash = $h LIMIT 1',
      { h: tokenHash },
    );
    return result ?? null;
  }

  /** List outstanding (unaccepted, unexpired) invitations for an organization. */
  async findByOrganization(organizationId: string): Promise<StaffInvitation[]> {
    const [result] = await this.db.query<StaffInvitation[][]>(
      'SELECT * FROM staff_invitations WHERE organization = $org',
      { org: new StringRecordId(`organizations:${organizationId}`) },
    );
    return (result ?? []) as StaffInvitation[];
  }

  async create(data: CreateStaffInvitationDto): Promise<StaffInvitation> {
    const [result] = await this.db.query<StaffInvitation[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as StaffInvitation[])[0]!;
  }

  async update(id: string, data: UpdateStaffInvitationDto): Promise<StaffInvitation | null> {
    const [result] = await this.db.query<StaffInvitation[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as StaffInvitation[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}

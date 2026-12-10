export type ArchiveRecordCategory =
  | 'all'
  | 'employee_id'
  | 'yard4_manifest'
  | 'mortuary_intake'
  | 'tenancy_log';

export interface ArchiveRegistryRecord {
  readonly code: string;
  readonly category: Exclude<ArchiveRecordCategory, 'all'>;
  readonly title: string;
  readonly dateLabel: string;
  readonly statusTag: string;
  readonly summary: string;
  readonly forensicFields: readonly {
    readonly label: string;
    readonly value: string;
  }[];
  readonly keywords: readonly string[];
}

export const SECUNDERABAD_2004_REGISTRY: readonly ArchiveRegistryRecord[] = [
  {
    code: 'SCR-1997-0412',
    category: 'employee_id',
    title: 'Keshav Rao — Yard 4 Track Inspector',
    dateLabel: '14 AUG 1997',
    statusTag: 'MISSING / UNCLAIMED',
    summary:
      'South Central Railway permanent-way inspector assigned to Secunderabad Yard 4. Clocked in for the 11:42 AM daylight freight inspection and never signed out.',
    forensicFields: [
      { label: 'Employee ID', value: 'SCR-1997-0412' },
      { label: 'Physical Profile', value: '6\'1" · Size 10 Boot' },
      { label: 'Assigned Post', value: 'Secunderabad Yard 4 · Track 4' },
      { label: 'Last Punch', value: '11:42 AM IST (Daylight Shift)' },
    ],
    keywords: ['keshav', 'rao', '6\'1', 'size 10', 'boot', 'employee', 'inspector', '11:42', 'yard 4'],
  },
  {
    code: 'JM-LOCKER-07',
    category: 'mortuary_intake',
    title: 'Gandhi Hospital Mortuary Annex — Locker #07 Intake',
    dateLabel: '15 AUG 1997',
    statusTag: 'BODY-SWAP DISCREPANCY',
    summary:
      'Inspector Pratap\'s official cover sheet claimed Locker #07 held Keshav Rao\'s 6\'1" (Size 10 boot) profile, yet the coroner\'s physical tray addendum recovered a scorched Size 7 Rubber Chappal — proving the body in Locker #07 was actually Subba Rao.',
    forensicFields: [
      { label: 'Locker Slot', value: 'Gandhi Hospital Mortuary Annex · Locker #07' },
      { label: 'Pratap Falsified Cover Tag', value: '6\'1" (185 cm) · Size 10 Boot (Keshav Profile)' },
      { label: 'Coroner Physical Addendum', value: 'Size 7 Rubber Chappal (24.5 cm — Subba Rao)' },
      { label: 'Countersigned By', value: 'Inspector Pratap (RPF)' },
    ],
    keywords: ['locker 7', 'locker #07', 'mortuary', 'gandhi', 'jubilee', 'body', 'keshav', 'subba rao', 'size 7', 'chappal', '6\'1', 'size 10', 'boot', 'pratap'],
  },
  {
    code: 'Y4-MAN-1997',
    category: 'yard4_manifest',
    title: '1997 Yard 4 Derailment Dispatch Manifest',
    dateLabel: '14 AUG 1997',
    statusTag: 'TIMESTAMP ALTERED',
    summary:
      'Official accident dossier claims the derailment occurred at 11:42 PM in heavy rain. Original brass telegraph tape still reads 11:42 AM — and Film Roll #09 is listed missing.',
    forensicFields: [
      { label: 'Official Report Time', value: '11:42 PM (Hand-Altered)' },
      { label: 'Telegraph Tape Time', value: '11:42 AM (Broad Daylight)' },
      { label: 'Photo Plate Index', value: '08 / 09 — ROLL #09 MISSING' },
      { label: 'Lead Officer', value: 'Inspector Pratap' },
    ],
    keywords: ['1997', 'yard 4', 'manifest', 'derailment', '11:42', 'roll 09', 'roll #09', 'track 4', 'pratap'],
  },
  {
    code: 'RPF-PRATAP-88',
    category: 'employee_id',
    title: 'Inspector Pratap — Railway Protection Force',
    dateLabel: '02 SEP 1997',
    statusTag: 'INTERNAL AUDIT HOLD',
    summary:
      'Sealed Track 4 evidence lockers within two hours of the 1997 crash. Confidential vigilance memo flags an unverified cash withdrawal at Mint Compound the same afternoon.',
    forensicFields: [
      { label: 'Badge Number', value: 'RPF-PRATAP-88' },
      { label: 'Division', value: 'Secunderabad Railway Police' },
      { label: 'Audit Note', value: 'Authorized Locker #07 seal & Roll #09 suppression' },
      { label: 'Known Contact', value: 'S. Rao (Room 13 Previous Tenant)' },
    ],
    keywords: ['pratap', 'inspector', 'police', 'killer', 'bribe', 'mint', 'rpf'],
  },
  {
    code: 'B13-LEASE-2001',
    category: 'tenancy_log',
    title: 'Room 13 Tenancy & Internal PBX Wiring',
    dateLabel: '19 NOV 2001',
    statusTag: 'INTERNAL INTERCOM',
    summary:
      'Building superintendent ledger confirms Room 13\'s previous tenant was Subba Rao, who wired Red Line 2 directly to the ground-floor intercom box & attic utility loop (Extension #102) inside the same building.',
    forensicFields: [
      { label: 'Previous Tenant', value: 'Subba Rao' },
      { label: 'Red Line 2 Wiring', value: 'Internal Building Intercom (Ground-Floor Box / Ext #102)' },
      { label: 'Leftover Property', value: '1 Dusty Storage Carton ("Prev. Tenant — Room 13")' },
      { label: 'Acoustic Note', value: 'Shared north shaft facing Secunderabad crossing bell' },
    ],
    keywords: ['subba rao', 'room 13', 'tenant', 'line 2', 'intercom', 'box', 'cardboard', 'ground-floor', 'upper floor', 'building'],
  },
  {
    code: 'MINT-DR-09',
    category: 'yard4_manifest',
    title: 'Mint Compound Darkroom — Roll #09 Disposition',
    dateLabel: '16 AUG 1997',
    statusTag: 'MARKED BLANK WHITE',
    summary:
      'Chemical processing sheet logs Roll #09 as an "overexposed blank white print" scheduled for incineration. Negative inversion note scratched out in pencil.',
    forensicFields: [
      { label: 'Roll Identifier', value: 'ROLL #09 (35mm Tri-X 400)' },
      { label: 'Official Status', value: 'Ruled Blank White / Destroyed' },
      { label: 'Lab Technician Note', value: 'Invert exposure under enlarger to recover daylight contrast' },
      { label: 'Signed Off By', value: 'S. Rao' },
    ],
    keywords: ['mint', 'darkroom', 'roll 09', 'roll #09', 'blank white', 'negative', 'invert', 'subba rao'],
  },
];

/**
 * Archivist CRT Terminal (`ArchiveTerminal.ts`).
 * Fast keyboard-searchable 2004 Secunderabad railway & mortuary registry
 * (employee IDs such as Keshav's 6'1", Size 10 Boot, 1997 Yard 4 manifests,
 * and Jubilee Mortuary Locker #07 intake records).
 */
export class BureauArchiveTerminal {
  private query = '';
  private category: ArchiveRecordCategory = 'all';
  private selectedCode: string = SECUNDERABAD_2004_REGISTRY[0]!.code;

  public setQuery(nextQuery: string): readonly ArchiveRegistryRecord[] {
    this.query = nextQuery;
    const matches = this.getFilteredRecords();
    if (matches.length > 0 && !matches.some((r) => r.code === this.selectedCode)) {
      this.selectedCode = matches[0]!.code;
    }
    return matches;
  }

  public setCategory(nextCategory: ArchiveRecordCategory): readonly ArchiveRegistryRecord[] {
    this.category = nextCategory;
    const matches = this.getFilteredRecords();
    if (matches.length > 0 && !matches.some((r) => r.code === this.selectedCode)) {
      this.selectedCode = matches[0]!.code;
    }
    return matches;
  }

  public selectRecord(code: string): ArchiveRegistryRecord | null {
    const found = SECUNDERABAD_2004_REGISTRY.find((r) => r.code === code) ?? null;
    if (found) {
      this.selectedCode = found.code;
    }
    return found;
  }

  public getFilteredRecords(): readonly ArchiveRegistryRecord[] {
    const tokens = this.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0);

    return SECUNDERABAD_2004_REGISTRY.filter((record) => {
      if (this.category !== 'all' && record.category !== this.category) {
        return false;
      }
      if (tokens.length === 0) return true;

      const haystack = [
        record.code,
        record.title,
        record.dateLabel,
        record.statusTag,
        record.summary,
        ...record.keywords,
        ...record.forensicFields.map((f) => `${f.label} ${f.value}`),
      ]
        .join(' ')
        .toLowerCase();

      return tokens.every((tok) => haystack.includes(tok));
    });
  }

  public getSelectedRecord(): ArchiveRegistryRecord | null {
    return (
      SECUNDERABAD_2004_REGISTRY.find((r) => r.code === this.selectedCode) ??
      this.getFilteredRecords()[0] ??
      null
    );
  }

  public getState(): {
    readonly query: string;
    readonly category: ArchiveRecordCategory;
    readonly selectedRecord: ArchiveRegistryRecord | null;
    readonly results: readonly ArchiveRegistryRecord[];
  } {
    return {
      query: this.query,
      category: this.category,
      selectedRecord: this.getSelectedRecord(),
      results: this.getFilteredRecords(),
    };
  }
}

export interface PhoneTranscriptEntry {
  readonly id: string;
  readonly timestampLabel: string;
  readonly line: 'LINE 1 (OUTSIDE)' | 'RED LINE 2 (INTERNAL)';
  readonly speaker: string;
  readonly message: string;
}

export interface RadioBulletinEvent {
  readonly id: string;
  readonly headline: string;
  readonly body: string;
  readonly frequencyLabel: string;
}

export interface PhoneInstrumentSnapshot {
  readonly line2Illuminated: boolean;
  readonly incomingCallActive: boolean;
  readonly expenseAdvancesClaimed: number;
  readonly totalRupeesAdvanced: number;
  readonly maxAdvances: number;
  readonly dialedDigits: string;
  readonly activeRadioBulletin: RadioBulletinEvent | null;
  readonly transcripts: readonly PhoneTranscriptEntry[];
}

const EXPENSE_ADVANCE_BEATS: readonly {
  readonly speaker: string;
  readonly dialogue: string;
  readonly radioBulletin: RadioBulletinEvent;
  readonly pinTitle: string;
  readonly pinSubtitle: string;
}[] = [
  {
    speaker: 'Subba Rao (Red Line 2)',
    dialogue:
      '"Five hundred rupees wired to your Room 13 ledger. Stick to the lost property report — do NOT poke around Gandhi Hospital Mortuary Locker #07."',
    radioBulletin: {
      id: 'radio_bulletin_1',
      frequencyLabel: 'ALL INDIA RADIO · HYDERABAD MW 738 kHz',
      headline: 'BREAKING BULLETIN: GANDHI MORTUARY LOCK #07 TAMPERED',
      body: 'Railway police sealed Ward C after night clerk Narsing discovered an altered 1997 intake tag on Locker #07 where a Size 7 chappal contradicted the 6\'1" railway profile.',
    },
    pinTitle: 'Line 2 Advance #1 (₹500)',
    pinSubtitle: 'Subba Rao Warned Off Locker #07',
  },
  {
    speaker: 'Subba Rao (Red Line 2)',
    dialogue:
      '"Another ₹500? Fine — check the tea stall watcher if you must, just stay off Track 4! [CLING-CLING... Secunderabad crossing bell echoes 0.18s behind your window!]"',
    radioBulletin: {
      id: 'radio_bulletin_2',
      frequencyLabel: 'ALL INDIA RADIO · HYDERABAD MW 738 kHz',
      headline: 'BREAKING BULLETIN: YARD 4 SIGNAL WITNESS ATTACKED',
      body: 'Police confirm a former Yard 4 telegraph clerk collapsed outside Secunderabad Road moments after mentioning "11:42 AM daylight film plates." Inspector Pratap has taken over the inquiry.',
    },
    pinTitle: 'Line 2 Advance #2 (₹1,000)',
    pinSubtitle: 'Crossing Bell Echo Caught on Line 2',
  },
  {
    speaker: 'Subba Rao (Red Line 2)',
    dialogue:
      '"Stop calling! Line 2 isn\'t an outside trunk — wait... why is the ceiling vent rattling right above your corkboard?"',
    radioBulletin: {
      id: 'radio_bulletin_3',
      frequencyLabel: 'ALL INDIA RADIO · HYDERABAD MW 738 kHz',
      headline: 'SPECIAL FLASH: MINT COMPOUND ARCHIVE FIRE CONTAINED',
      body: 'Authorities report an attempted arson on 1997 Secunderabad Yard 4 negative ledgers. Only Roll #09 remains unaccounted for.',
    },
    pinTitle: 'Line 2 Intercom Exposed',
    pinSubtitle: 'Extension #102 Is Inside Room 13 Building',
  },
];

/**
 * Bakelite Rotary Desk Phone Instrument (`PhoneInstrument.ts`).
 * - Physically illuminates Red Line 2 on incoming/active calls from "Subba Rao".
 * - Supports dialing and calling Subba Rao for ₹500 expense advances that advance
 *   the plot and trigger breaking murder bulletins on the Windowsill Radio.
 */
export class BureauPhoneInstrument {
  private line2Illuminated = true; // Lit on startup as an intriguing Minute-0 hook
  private incomingCallActive = true;
  private expenseAdvancesClaimed = 0;
  private dialedDigits = '';
  private activeRadioBulletin: RadioBulletinEvent | null = null;
  private transcripts: PhoneTranscriptEntry[] = [
    {
      id: 'call_init_0',
      timestampLabel: '22:14 IST',
      line: 'RED LINE 2 (INTERNAL)',
      speaker: 'Subba Rao (Voicemail)',
      message:
        '"Welcome to Bureau 13. Your first ₹500 case advance is ready whenever you call Line 2. Keep the shutters drawn during the monsoon."',
    },
  ];

  private readonly onLine2LightChange?: (illuminated: boolean) => void;
  private readonly onRadioBulletin?: (bulletin: RadioBulletinEvent) => void;
  private readonly onDiscovery?: (finding: {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly backNote: string;
  }) => void;

  constructor(options?: {
    readonly onLine2LightChange?: (illuminated: boolean) => void;
    readonly onRadioBulletin?: (bulletin: RadioBulletinEvent) => void;
    readonly onDiscovery?: (finding: {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly backNote: string;
    }) => void;
  }) {
    this.onLine2LightChange = options?.onLine2LightChange;
    this.onRadioBulletin = options?.onRadioBulletin;
    this.onDiscovery = options?.onDiscovery;
  }

  public triggerIncomingSubbaRaoCall(): void {
    this.line2Illuminated = true;
    this.incomingCallActive = true;
    this.onLine2LightChange?.(true);
  }

  public answerRedLine2(): PhoneTranscriptEntry {
    this.incomingCallActive = false;
    this.line2Illuminated = true;
    this.onLine2LightChange?.(true);

    const entry: PhoneTranscriptEntry = {
      id: `answer_${this.transcripts.length + 1}`,
      timestampLabel: '22:18 IST',
      line: 'RED LINE 2 (INTERNAL)',
      speaker: 'Subba Rao',
      message:
        '"You picked up on Red Line 2. Listen closely: check the watcher across Secunderabad Road with your SLR camera, and dial me when you need a ₹500 expense advance."',
    };
    this.transcripts = [entry, ...this.transcripts];
    return entry;
  }

  public dialDigit(digit: string): string {
    if (!/^[0-9]$/.test(digit)) return this.dialedDigits;
    this.dialedDigits = (this.dialedDigits + digit).slice(-6);
    if (this.dialedDigits.endsWith('102')) {
      this.requestExpenseAdvance();
      this.dialedDigits = '';
    }
    return this.dialedDigits;
  }

  public clearDialedDigits(): void {
    this.dialedDigits = '';
  }

  /**
   * Calls "Subba Rao" on Red Line 2 for a ₹500 expense advance, physically illuminating
   * Red Line 2, advancing the narrative beat, and triggering a Windowsill Radio bulletin.
   */
  public requestExpenseAdvance(): {
    readonly granted: boolean;
    readonly totalRupees: number;
    readonly bulletin: RadioBulletinEvent | null;
  } {
    if (this.expenseAdvancesClaimed >= EXPENSE_ADVANCE_BEATS.length) {
      return {
        granted: false,
        totalRupees: this.expenseAdvancesClaimed * 500,
        bulletin: this.activeRadioBulletin,
      };
    }

    const beat = EXPENSE_ADVANCE_BEATS[this.expenseAdvancesClaimed]!;
    this.expenseAdvancesClaimed += 1;
    this.line2Illuminated = true;
    this.incomingCallActive = false;
    this.onLine2LightChange?.(true);

    const entry: PhoneTranscriptEntry = {
      id: `advance_${this.expenseAdvancesClaimed}`,
      timestampLabel: `22:${20 + this.expenseAdvancesClaimed * 7} IST`,
      line: 'RED LINE 2 (INTERNAL)',
      speaker: beat.speaker,
      message: beat.dialogue,
    };
    this.transcripts = [entry, ...this.transcripts];
    this.activeRadioBulletin = beat.radioBulletin;

    this.onRadioBulletin?.(beat.radioBulletin);
    this.onDiscovery?.({
      id: `pin_phone_advance_${this.expenseAdvancesClaimed}`,
      title: beat.pinTitle,
      subtitle: beat.pinSubtitle,
      backNote: `${beat.dialogue} — Radio Flash: ${beat.radioBulletin.headline}`,
    });

    return {
      granted: true,
      totalRupees: this.expenseAdvancesClaimed * 500,
      bulletin: beat.radioBulletin,
    };
  }

  public setActiveRadioBulletin(bulletin: RadioBulletinEvent): void {
    this.activeRadioBulletin = bulletin;
  }

  public hangUp(): void {
    this.incomingCallActive = false;
    this.line2Illuminated = false;
    this.onLine2LightChange?.(false);
  }

  public getSnapshot(): PhoneInstrumentSnapshot {
    return {
      line2Illuminated: this.line2Illuminated,
      incomingCallActive: this.incomingCallActive,
      expenseAdvancesClaimed: this.expenseAdvancesClaimed,
      totalRupeesAdvanced: this.expenseAdvancesClaimed * 500,
      maxAdvances: EXPENSE_ADVANCE_BEATS.length,
      dialedDigits: this.dialedDigits,
      activeRadioBulletin: this.activeRadioBulletin,
      transcripts: this.transcripts.map((t) => ({ ...t })),
    };
  }
}

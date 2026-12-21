/** localStorage key: token of the last ยื่นเองที่ป้อม card opened on this phone (/self/<token>). */
export const LAST_SELF_KEY = 'svp_self_last';
/** localStorage key: the expiry date the "อย่าลืมกดบันทึกบัตร" box was last shown for on this card (shown again when the date changes). */
export const cardNoteKey = (token: string) => `svp_self_card_note:${token}`;

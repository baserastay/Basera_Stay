/** Characters nobody can see (zero-width, text direction) come along when an address is copied from WhatsApp or a contact card, and the browser then refuses the address. A visible space stays, so two addresses never melt into one. */
const HIDDEN = new RegExp('[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}]', 'gu')
export const cleanEmail = (v: string) => v.replace(HIDDEN, '')

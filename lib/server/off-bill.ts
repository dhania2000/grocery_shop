/** Items an owner took off the selling screen: their ids, in one line of shop_settings. The item itself is not touched. */
export const OFF_BILL = 'pos_hidden'
export const offBillIds = (value?: string | null) => new Set((value ?? '').split(',').filter(Boolean).map(Number))

import { rupees } from './money'

/** The reminder a customer gets on WhatsApp. Stars make the amount bold there. */
export const dueMessage = ({ name, shop, due, upi }: { name: string; shop: string; due: number; upi?: string }) => [
  `आदरणीय ${name} जी,`, 'सादर नमस्ते 🙏', '',
  `*${shop}* में आपके खाते की बकाया राशि *${rupees(due)}* है।`,
  'आपसे विनम्र निवेदन है कि अपनी सुविधानुसार इसका भुगतान कर दें।', '',
  ...(upi ? [`UPI से भुगतान: ${upi}`, ''] : []),
  'यदि भुगतान कर चुके हैं, तो कृपया हमें बता दें।', '',
  'आपके सहयोग के लिए धन्यवाद।', `*${shop}*`,
].join('\n')

// Preserve each side of a recorded transaction; never substitute the owner for
// a missing counterparty name. Used by both native clients and the web ledger.
export function transactionParties(item, owner) {
 const incoming=String(item.type||item.transaction_type||'').toUpperCase()==='IN';
 const ownerName=String(owner.customerName||owner.accountName||owner.TK||'').trim();
 const ownerNumber=String(owner.STK||owner.accountNumber||owner.stk||'').trim();
 const counterpartyName=String(item.counterparty_name||item.counterpartyName||(incoming?item.senderName||item.sender_name:item.receiverName||item.receiver_name)||'').trim();
 const counterpartyNumber=String(item.counterparty_account||item.counterpartyAccount||(incoming?item.senderAccount||item.sender_account:item.receiverAccount||item.receiver_account)||'').trim();
 const senderName=String(item.senderName||item.sender_name||item.from_name||(incoming?counterpartyName:ownerName)||'—').trim();
 const senderAccount=String(item.senderAccount||item.sender_account||item.from_number||(incoming?counterpartyNumber:ownerNumber)||'').trim();
 const recipientName=String(item.recipientName||item.recipient_name||item.receiverName||item.receiver_name||item.to_name||(incoming?ownerName:counterpartyName)||'—').trim();
 const recipientAccount=String(item.recipientAccount||item.recipient_account||item.recipient_account_number||item.receiverAccount||item.receiver_account||item.receiver_account_number||(incoming?ownerNumber:counterpartyNumber)||'').trim();
 return {senderName,sender_name:senderName,from_name:senderName,senderAccount,sender_account:senderAccount,from_number:senderAccount,
 recipientName,recipient_name:recipientName,receiverName:recipientName,receiver_name:recipientName,to_name:recipientName,
 recipientAccount,recipient_account:recipientAccount,recipient_account_number:recipientAccount,receiverAccount:recipientAccount,receiver_account:recipientAccount,receiver_account_number:recipientAccount,isIncome:incoming,is_income:incoming};
}

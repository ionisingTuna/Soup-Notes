export function passphraseHint(passphrase:string){
 const n=Array.from(passphrase).length;
 const count=`${n} ${n===1?'character':'characters'}`;
 if(n===0)return `${count} · Enter a passphrase. Several unrelated words are a good choice.`;
 if(n<8)return `${count} · Very short and easier to guess offline.`;
 if(n<12)return `${count} · Short. Add unrelated words to make guessing harder.`;
 if(n<16)return `${count} · Better length. Avoid common phrases and repeated characters.`;
 return `${count} · Good length. Predictable phrases can still be weak.`;
}

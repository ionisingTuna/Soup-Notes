// Shared preset dictionary (version z1) for deflate: common English, German and Irish
// words plus note/todo phrases. Both devices ship the same text; nothing is learned or sent.
import {deflateSync, inflateSync} from 'fflate';
const DICT_TEXT=`the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us is are was were been has had did said each many more much very own same off too old tell feel try ask need call buy pay book send pick fix clean order email call phone water milk eggs bread butter cheese rice chicken apples bananas coffee tea sugar salt doctor dentist gym school office meeting rent bills tax invoice car service birthday gift parcel post pharmacy prescription passport flight tickets hotel train bus sunday monday tuesday wednesday thursday friday saturday tomorrow tonight morning afternoon evening urgent remember appointment deadline report review team family mum dad mom kids laundry vacuum trash bins recycling kitchen bathroom garden plants der die das und ist ich sie er es mit von zu den im für auf an auch sich dem kann nicht ein eine in zu haben sein werden bei oder aber wie durch zum aus vor nach über unter zwischen heute morgen gestern woche monat jahr zeit arbeit kaufen einkaufen arzt termin anrufen bezahlen rechnung geburtstag geschenk milch brot eier butter käse apfel wasser kaffee schule kinder auto bahn flug hotel urlaub wichtig dringend erledigen abholen schicken anruf haus wohnung küche bad garten wäsche müll post paket apotheke rezept pass versicherung steuer miete ne le is agus mé tú sé sí muid sibh siad ar in ag go le do do mo a an na bhfuil tá níl ní ach mar leis chuig ó roimh tar faoi idir inniu amárach inné seachtain mí bliana am obair ceannach siopadóireacht dochtúir coinne glaoch íoc sonrasc breithlá bronntanas bainne im uibheacha cáis tae caife uisce scoil páistí carr bus traenach eitilt óstán tábhachtach práinneach cinnte pioc suas seol teach árasán cistin seomra folctha gairdín níochán bruscar post pacáiste cógaslann oideas pas árachas cáin cíos
[ ]\u0020
[x]\u0020
TODO
DONE
`;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const dictionary=encoder.encode(DICT_TEXT);
export function dictDeflate(note:string):Uint8Array{return deflateSync(encoder.encode(note),{dictionary,level:9});}
export function dictInflate(bytes:Uint8Array):string{
 const text=decoder.decode(inflateSync(bytes,{dictionary}));
 if(text.length>360_000)throw new Error('Expanded note exceeds size limit');
 return text;
}

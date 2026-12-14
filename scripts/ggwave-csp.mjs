import {readFile,writeFile} from 'node:fs/promises';
const base=new URL('../node_modules/ggwave/',import.meta.url);
const code=await readFile(new URL('ggwave.js',base),'utf8');
const start=code.indexOf('function createNamedFunction(name,body)');
const end=code.indexOf('function extendError(',start);
if(start<0||end<0||!code.slice(start,end).includes('new Function'))throw new Error('ggwave CSP patch does not match locked dependency');
let safe=code.slice(0,start)+'function createNamedFunction(name,body){const wrapper=function(){return body.apply(this,arguments)};return Object.defineProperty(wrapper,"name",{value:makeLegalFunctionName(name)})}'+code.slice(end);
const invoker=safe.indexOf('function craftInvokerFunction('), after=safe.indexOf('function heap32VectorToArray',invoker);
if(invoker<0||after<0||!safe.slice(invoker,after).includes('new_(Function'))throw new Error('ggwave invoker patch does not match locked dependency');
safe=safe.slice(0,invoker)+`function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
 const count=argTypes.length-2;
 if(count<0)throwBindingError('Invalid binding');
 const method=argTypes[1]!==null&&classType!==null;
 const needsStack=argTypes.slice(1).some(t=>t!==null&&t.destructorFunction===undefined);
 return createNamedFunction(humanName,function(...args){
  if(args.length!==count)throwBindingError('Incorrect argument count: '+humanName);
  const stack=needsStack?[]:null, wire=[], types=[];
  if(method){wire.push(argTypes[1].toWireType(stack,this));types.push(argTypes[1]);}
  for(let i=0;i<count;i++){wire.push(argTypes[i+2].toWireType(stack,args[i]));types.push(argTypes[i+2]);}
  const value=cppInvokerFunc(cppTargetFunc,...wire);
  if(stack)runDestructors(stack);else types.forEach((type,i)=>{if(type.destructorFunction!==null)type.destructorFunction(wire[i]);});
  if(argTypes[0].name!=='void')return argTypes[0].fromWireType(value);
 });
}`+safe.slice(after);
await writeFile(new URL('ggwave-noeval.js',base),safe);

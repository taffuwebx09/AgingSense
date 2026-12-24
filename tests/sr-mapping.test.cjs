const assert=require("node:assert/strict");
const {test}=require("node:test");
const {processProjection}=require("../server/processor.cjs");
const cases=[
 ["Added to bag","OPS"],["Re-attempt at RCN","OPS"],
 ["On hold. Finance embargo","CS"],["On hold. Recipient unable to accept delivery","CS"],
 ["Seller/CWH permanently closed","CS"],["Brand box","CS"],
 ["Package missing in audit","Security"],["Short bag","Security"],["Short shipment","Security"],
 ["Under security investigation","Security"],["Barcode/QR mismatch","Security"],
 ["  RE–ATTEMPT  AT RCN  ","OPS"],["Re attempt at RCN","OPS"],
 ["Unmapped reason","Other"],["","Other"]
];
for(const [sr,expected] of cases){
 test("SR "+JSON.stringify(sr)+" → "+expected,()=>{
  const source={waybill_number:"123",SR:sr,Remark:"Other",rtag:"A1",flms:"F1"};
  const {enriched}=processProjection([source],[{rtag:"A1",Area:"Area A"}],[{flms:"F1","PUT APP":"Location F"}]);
  assert.equal(enriched[0].Remark,expected);
  assert.equal(enriched[0].SR,sr);
  assert.equal(enriched[0].Area,"Area A");
  assert.equal(enriched[0].Put_App,"Location F");
  assert.equal(source.Remark,"Other");
 });
}

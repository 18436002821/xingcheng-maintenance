import {test} from 'node:test';
import assert from 'node:assert/strict';
import {costDraft} from '../src/costDraft.ts';
test('金额清空后按零保存，不影响重新输入',()=>{const blank=costDraft([{name:'水管',qty:'1',price:''}],'');assert.equal(blank.error,'');assert.equal(blank.total,0);assert.equal(blank.materials[0].price,0);const filled=costDraft([{name:'水管',qty:'2',price:'12.50'}],'20');assert.equal(filled.total,45)});
test('空数量与零数量明确提示具体材料行',()=>{for(const qty of ['', '0'])assert.match(costDraft([{name:'水管',qty,price:'0'}],'0').error,/第 1 项材料：数量/)});
test('未完成材料草稿仍应禁止保存费用或完成任务',()=>{assert.match(costDraft([{name:'',qty:'1',price:''}],'0').error,/名称/);assert.match(costDraft([{name:'水管',qty:'1',price:'-2'}],'0').error,/单价/)});
test('非数值、负人工费和超范围金额不能保存',()=>{for(const value of ['abc','-1','100000'])assert.match(costDraft([],value).error,/人工费/)});

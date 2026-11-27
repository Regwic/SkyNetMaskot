import test from 'node:test';
import assert from 'node:assert/strict';
import {findAddress,recommend,plans,routers,ceiling,validInn} from './public/domain.mjs';

test('подбор ограничен учебной матрицей адресов',()=>{
  const house=findAddress('ул. Репищева, д. 20');
  assert.equal(house.name,'ул. Репищева, 20');
  assert.deepEqual(recommend(house,{}),['basic','fast']);
  assert.equal(findAddress('ул. Репищева, 20 корпус 2'),undefined);
  assert.deepEqual(recommend(undefined,{}),[]);
});

test('нагрузка и ограничение роутера учитываются независимо',()=>{
  const house=findAddress('пр. Медиков, 3');
  assert.equal(recommend(house,{people:4,calls:true,games:true})[0],'giga');
  assert.equal(ceiling(plans.giga,routers.old),100);
  assert.equal(ceiling(plans.giga,routers.old,true),100);
  assert.equal(ceiling(plans.giga,routers.new),1000);
  assert.equal(ceiling(plans.giga,routers.unknown),null);
});

test('ИНН юрлица с неверной контрольной суммой отклоняется',()=>{
  assert.equal(validInn('7800000010'),true);
  assert.equal(validInn('7800000011'),false);
});

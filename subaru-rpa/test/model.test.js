import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchVehicleModel} from '../src/scheduler.js';
for(const [model,options,want] of [
 ['Forester Sport',['Forester','Forester 2.5X'],'Forester'],
 ['forester SPORT',['Forester','Forester Sport'],'Forester Sport'],
 ['Forester Sport',['Forester 2.5XT'],null],
 ['Outback Onyx Edition XT',['Outback'],'Outback'],
 ['Impreza WRX Sport',['Impreza','Impreza WRX'],'Impreza WRX'],
 ['WRX',['Impreza WRX'],'Impreza WRX'],
 ['WRX STI',['Impreza WRX STI'],'Impreza WRX STI'],
 ['Impreza WRX',['Impreza'],null],
 ['ForesterX',['Forester'],null],
 ['Forester Sport',['Outback'],null],
 ['Grand Cherokee Limited',['Grand Cherokee'],'Grand Cherokee']
])test(model+' -> '+want+' '+options,()=>assert.equal(matchVehicleModel({vehicle_make:'Subaru',vehicle_year:'2004',vehicle_model:model},options),want));

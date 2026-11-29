import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocateByWeights, allocateEqual, sumPoisha, POISHA_PER_TAKA } from '../utils/money.js';

test('Golden Calculation Test — Doc §8 Three-Resident Mess Worked Example', () => {
    // Resident A, B, C: meals 20, 30, 50 (total 100 units)
    const mealUnits = [20, 30, 50];
    const totalFoodCostBDT = 10000;
    const totalFoodCostPoisha = totalFoodCostBDT * POISHA_PER_TAKA; // 1,000,000 poisha

    const totalBillBDT = 3000;
    const totalBillPoisha = totalBillBDT * POISHA_PER_TAKA; // 300,000 poisha

    // 1. Allocate food costs by meal weights (Doc §8)
    const foodShares = allocateByWeights(totalFoodCostPoisha, mealUnits);
    assert.equal(sumPoisha(foodShares), totalFoodCostPoisha, 'Food shares sum must exactly equal total food cost');
    assert.deepEqual(foodShares, [200000, 300000, 500000], 'Food share poisha: A=2,000, B=3,000, C=5,000');

    // 2. Allocate bill equally among 3 members (Doc §8)
    const billShares = allocateEqual(totalBillPoisha, 3);
    assert.equal(sumPoisha(billShares), totalBillPoisha, 'Bill shares sum must exactly equal total bill');
    assert.deepEqual(billShares, [100000, 100000, 100000], 'Bill share poisha: A=1,000, B=1,000, C=1,000');

    // 3. Total charges
    const totalCharges = [
        foodShares[0] + billShares[0], // A: 3,000
        foodShares[1] + billShares[1], // B: 4,000
        foodShares[2] + billShares[2], // C: 6,000
    ];
    assert.deepEqual(totalCharges, [300000, 400000, 600000], 'Total charge poisha: A=3,000, B=4,000, C=6,000');

    // 4. Contributions and personal payments
    // A contributes 7,000 to fund; B pays 4,000 food supplier; C pays 3,000 bill
    const paidByMember = [
        7000 * POISHA_PER_TAKA, // A
        4000 * POISHA_PER_TAKA, // B
        3000 * POISHA_PER_TAKA, // C
    ];

    // 5. Closing Credit = Paid - Total Charge (Doc §8)
    const closingCredits = [
        paidByMember[0] - totalCharges[0],
        paidByMember[1] - totalCharges[1],
        paidByMember[2] - totalCharges[2],
    ];

    assert.equal(closingCredits[0], 4000 * POISHA_PER_TAKA, 'A receives/retains +4,000 BDT credit');
    assert.equal(closingCredits[1], 0, 'B has exactly 0 balance');
    assert.equal(closingCredits[2], -3000 * POISHA_PER_TAKA, 'C owes 3,000 BDT (-3,000 credit)');

    // 6. Common fund reconciliation:
    // A's 7,000 contribution - 6,000 paid from fund to food supplier = 1,000 in fund
    const fundAssets = 7000 * POISHA_PER_TAKA - 6000 * POISHA_PER_TAKA; // 1,000 BDT
    const sumClosingCredits = sumPoisha(closingCredits); // 4000 + 0 - 3000 = 1000 BDT
    assert.equal(fundAssets, sumClosingCredits, 'Accounting Equation holds: Fund Assets === Sum of Member Closing Credits');
});


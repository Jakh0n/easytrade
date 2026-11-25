// function countDown(n){
//     if ( n === 0) {
//         return
//     }

//     console.log(n);

//     countDown(n-1)
    
    
// }

// const result = countDown(5)


                                 // Q1. What is the difference between var, let, and const?
// Answer (English):

// var, let, and const are used to declare variables in JavaScript.
// - var is function-scoped and can be redeclared and reassigned.
// - let is block-scoped and can be reassigned, but it cannot be redeclared in the same scope.
// - const is block-scoped and cannot be reassigned or redeclared in the same scope.                

// var a = 10 
// var a = 20
// console.log(a);

// function variables() {
//     const num = 10
//     num = 40
//     console.log(num);
    
// }

// variables()

                                    // If const can't be reassigned, why can we still change properties of a const object?

// const prevents reassigment of variable but it does not make the object immutable. we can change the data inside the object and the variable still references same object it means the name we did not changed

// const user = { name: "Jakhon" };

// user.name = "Ali"; // Allowed

// console.log(user.name); // Ali

// // user = {}; // Error

// function mostFrequent(nums){
//     const count = new Map()
//     let best = nums[0]

//     for (const n of nums){
//         count.set(n, (count.get(n) || 0)+1)
//     if (count.get(n)> count.get(best) ) best = n
//     }
//     return best
// }

// const result = mostFrequent([1,1,3,2,3,1])
// console.log(result);

// 2

// function duplicate(nums){
//     const seen = new Set()

//     for (const n of nums){
//         if(seen.has(n)){
//             return true
//         }
//         seen.add(n)
//     }
//     return false
// }

// const result = duplicate([8,5,9,2,3,1])
// console.log(result);

//3

// function twoSum(nums, target){
//     const map = new Map()

//     for(let i = 0; i< nums.length; i++){
//         const n = nums[i]
//         const need = target - n

//         if (map.has(need)){
//             return [map.get(need), i]
//         }
//         map.set(n, i)
//     }
//     return []
// }

// const result = twoSum([8,5,9,2,3,1], 9)

// console.log(result);

// Problem 4: First Repeated Number

// Masala: massivda birinchi bo’lib takrorlangan sonni qaytaring. Takrorlangan son bo’lmasa, -1 qaytaring.

// Bu yerda “birinchi takrorlangan” degani: massivni chapdan o’ngga yurganda, ikkinchi marta uchragan son birinchi bo’lib topilgani.

// [4, 2, 7, 2, 4]  →  2

// SOLUTION

// function repeatNum(nums){
//     const seen = new Set()
//     for (const n of nums){
//         if (seen.has(n)){
//             return n
//         }
//         seen.add(n)
//     }
//     return -1
// }


// const result = repeatNum([1, 2, 3])
// console.log(result);


// Problem 5: Count Frequency

// Masala: massivdagi har bir son necha marta uchraganini Map ko’rinishida qaytaring.

// [1, 2, 2, 3, 3, 3]  →  Map { 1 → 1, 2 → 2, 3 → 3 }
// ["a", "b", "a"]     →  Map { "a" → 2, "b" → 1 }
// []                  →  Map {} (bo'sh)

// function countFrecuency(nums){
//     const count = new Map()
//     for (const n of nums){
//        count.set(n, (count.get(n) || 0) +1)
//     }
//     return count 
// }

// const result = countFrecuency([4, 5, 4, 6, 5])
// console.log(result);

// const user = {
//     name: "Ali",

//     sayhello(){
//         console.log(this.name);
//     }

// }




// const result = user.sayhello()


const user1 = {
    name: "Ali"
}

const user2 = {
    name: "Bek"
}

function sayHello(){
    console.log("Hello " + this.name);
    
}

const result = sayHello.call(user1)
console.log(result);

#![forbid(unsafe_code)]
use core::cmp::Ordering;

use core::sync::atomic::{AtomicU64, Ordering as Memory};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Overflow;

pub type R<T> = Result<T, Overflow>;

static WORK: AtomicU64 = AtomicU64::new(0);

pub fn tick(units: u64) { WORK.fetch_add(units, Memory::Relaxed); }

pub fn work() -> u64 { WORK.load(Memory::Relaxed) }

pub trait Same {
    fn same(&self, other: &Self) -> bool;
}

pub trait Key {
    fn key(&self, other: &Self) -> Ordering;
}

impl Same for bool {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for bool {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for u8 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for u8 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for u16 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for u16 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for u32 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for u32 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for u64 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for u64 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for i8 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for i8 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for i16 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for i16 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for i32 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for i32 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for i64 {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl Key for i64 {
    fn key(&self, other: &Self) -> Ordering { self.cmp(other) }
}

impl Same for Ordering {
    fn same(&self, other: &Self) -> bool { self == other }
}

impl<A: Key, B: Key> Key for (A, B) {
    fn key(&self, other: &Self) -> Ordering { match self.0.key(&other.0) { Ordering::Equal => self.1.key(&other.1), decided => decided, } }
}

pub fn equal<T: Same>(a: T, b: T) -> bool { a.same(&b) }

pub fn compare<T: Key>(a: T, b: T) -> Ordering { a.key(&b) }

pub fn nat_add(p0: u64, p1: u64) -> R<u64> {
    match u64::checked_add(p0, p1) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<u64, Overflow>(Overflow)
        }
    }
}

pub fn nat_sub(p0: u64, p1: u64) -> u64 {
    u64::saturating_sub(p0, p1)
}

pub fn nat_mul(p0: u64, p1: u64) -> R<u64> {
    match u64::checked_mul(p0, p1) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<u64, Overflow>(Overflow)
        }
    }
}

pub fn nat_quot(p0: u64, p1: u64, p2: u64) -> u64 {
    u64::checked_div(p0, p1).unwrap_or(p2)
}

pub fn nat_rem(p0: u64, p1: u64, p2: u64) -> u64 {
    u64::checked_rem(p0, p1).unwrap_or(p2)
}

pub fn nat_eq(p0: u64, p1: u64) -> bool {
    core::cmp::PartialEq::eq(&p0, &p1)
}

pub fn nat_le(p0: u64, p1: u64) -> bool {
    core::cmp::PartialOrd::le(&p0, &p1)
}

pub fn nat_lt(p0: u64, p1: u64) -> bool {
    core::cmp::PartialOrd::lt(&p0, &p1)
}

pub fn nat_succ(p0: u64) -> R<u64> {
    match u64::checked_add(p0, 1u64) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<u64, Overflow>(Overflow)
        }
    }
}

pub fn int_add(p0: i64, p1: i64) -> R<i64> {
    match i64::checked_add(p0, p1) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<i64, Overflow>(Overflow)
        }
    }
}

pub fn int_sub(p0: i64, p1: i64) -> R<i64> {
    match i64::checked_sub(p0, p1) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<i64, Overflow>(Overflow)
        }
    }
}

pub fn int_mul(p0: i64, p1: i64) -> R<i64> {
    match i64::checked_mul(p0, p1) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<i64, Overflow>(Overflow)
        }
    }
}

pub fn int_neg(p0: i64) -> R<i64> {
    match i64::checked_neg(p0) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<i64, Overflow>(Overflow)
        }
    }
}

pub fn int_quot(p0: i64, p1: i64, p2: i64) -> R<i64> {
    { let value = { let (a, b, z): (i64, i64, i64) = (p0, p1, p2); if b == 0 { Some(z) } else { a.checked_div(b) } }; match value {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<i64, Overflow>(Overflow)
        }
    } }
}

pub fn int_rem(p0: i64, p1: i64, p2: i64) -> i64 {
    { let (a, b, z): (i64, i64, i64) = (p0, p1, p2); if b == 0 { z } else { a.wrapping_rem(b) } }
}

pub fn bool_not(p0: bool) -> bool {
    !p0
}

pub fn bool_and(p0: bool, p1: bool) -> bool {
    if p0 {
        p1
    } else {
        false
    }
}

pub fn bool_or(p0: bool, p1: bool) -> bool {
    if p0 {
        true
    } else {
        p1
    }
}

pub mod fixed_u8 {
    pub fn checked_add(p0: u8, p1: u8) -> Option<u8> {
        u8::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: u8, p1: u8) -> Option<u8> {
        u8::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: u8, p1: u8) -> Option<u8> {
        u8::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: u8, p1: u8) -> Option<u8> {
        u8::checked_div(p0, p1)
    }

    pub fn bit_and(p0: u8, p1: u8) -> u8 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: u8, p1: u8) -> u8 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: u8, p1: u8) -> u8 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: u8) -> u8 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: u8, p1: u32) -> Option<u8> {
        u8::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: u8, p1: u32) -> Option<u8> {
        u8::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<u8> {
        u8::try_from(p0).ok()
    }
}

pub mod fixed_u16 {
    pub fn checked_add(p0: u16, p1: u16) -> Option<u16> {
        u16::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: u16, p1: u16) -> Option<u16> {
        u16::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: u16, p1: u16) -> Option<u16> {
        u16::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: u16, p1: u16) -> Option<u16> {
        u16::checked_div(p0, p1)
    }

    pub fn bit_and(p0: u16, p1: u16) -> u16 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: u16, p1: u16) -> u16 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: u16, p1: u16) -> u16 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: u16) -> u16 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: u16, p1: u32) -> Option<u16> {
        u16::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: u16, p1: u32) -> Option<u16> {
        u16::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<u16> {
        u16::try_from(p0).ok()
    }
}

pub mod fixed_u32 {
    pub fn checked_add(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_div(p0, p1)
    }

    pub fn bit_and(p0: u32, p1: u32) -> u32 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: u32, p1: u32) -> u32 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: u32, p1: u32) -> u32 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: u32) -> u32 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: u32, p1: u32) -> Option<u32> {
        u32::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<u32> {
        u32::try_from(p0).ok()
    }
}

pub mod fixed_u64 {
    pub fn checked_add(p0: u64, p1: u64) -> Option<u64> {
        u64::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: u64, p1: u64) -> Option<u64> {
        u64::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: u64, p1: u64) -> Option<u64> {
        u64::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: u64, p1: u64) -> Option<u64> {
        u64::checked_div(p0, p1)
    }

    pub fn bit_and(p0: u64, p1: u64) -> u64 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: u64, p1: u64) -> u64 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: u64, p1: u64) -> u64 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: u64) -> u64 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: u64, p1: u32) -> Option<u64> {
        u64::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: u64, p1: u32) -> Option<u64> {
        u64::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<u64> {
        u64::try_from(p0).ok()
    }
}

pub mod fixed_i8 {
    pub fn checked_add(p0: i8, p1: i8) -> Option<i8> {
        i8::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: i8, p1: i8) -> Option<i8> {
        i8::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: i8, p1: i8) -> Option<i8> {
        i8::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: i8, p1: i8) -> Option<i8> {
        i8::checked_div(p0, p1)
    }

    pub fn bit_and(p0: i8, p1: i8) -> i8 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: i8, p1: i8) -> i8 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: i8, p1: i8) -> i8 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: i8) -> i8 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: i8, p1: u32) -> Option<i8> {
        i8::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: i8, p1: u32) -> Option<i8> {
        i8::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<i8> {
        i8::try_from(p0).ok()
    }
}

pub fn checked_neg_i8(p0: i8) -> Option<i8> {
    i8::checked_neg(p0)
}

pub mod fixed_i16 {
    pub fn checked_add(p0: i16, p1: i16) -> Option<i16> {
        i16::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: i16, p1: i16) -> Option<i16> {
        i16::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: i16, p1: i16) -> Option<i16> {
        i16::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: i16, p1: i16) -> Option<i16> {
        i16::checked_div(p0, p1)
    }

    pub fn bit_and(p0: i16, p1: i16) -> i16 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: i16, p1: i16) -> i16 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: i16, p1: i16) -> i16 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: i16) -> i16 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: i16, p1: u32) -> Option<i16> {
        i16::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: i16, p1: u32) -> Option<i16> {
        i16::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<i16> {
        i16::try_from(p0).ok()
    }
}

pub fn checked_neg_i16(p0: i16) -> Option<i16> {
    i16::checked_neg(p0)
}

pub mod fixed_i32 {
    pub fn checked_add(p0: i32, p1: i32) -> Option<i32> {
        i32::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: i32, p1: i32) -> Option<i32> {
        i32::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: i32, p1: i32) -> Option<i32> {
        i32::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: i32, p1: i32) -> Option<i32> {
        i32::checked_div(p0, p1)
    }

    pub fn bit_and(p0: i32, p1: i32) -> i32 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: i32, p1: i32) -> i32 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: i32, p1: i32) -> i32 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: i32) -> i32 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: i32, p1: u32) -> Option<i32> {
        i32::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: i32, p1: u32) -> Option<i32> {
        i32::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<i32> {
        i32::try_from(p0).ok()
    }
}

pub fn checked_neg_i32(p0: i32) -> Option<i32> {
    i32::checked_neg(p0)
}

pub mod fixed_i64 {
    pub fn checked_add(p0: i64, p1: i64) -> Option<i64> {
        i64::checked_add(p0, p1)
    }

    pub fn checked_sub(p0: i64, p1: i64) -> Option<i64> {
        i64::checked_sub(p0, p1)
    }

    pub fn checked_mul(p0: i64, p1: i64) -> Option<i64> {
        i64::checked_mul(p0, p1)
    }

    pub fn checked_quot(p0: i64, p1: i64) -> Option<i64> {
        i64::checked_div(p0, p1)
    }

    pub fn bit_and(p0: i64, p1: i64) -> i64 {
        core::ops::BitAnd::bitand(p0, p1)
    }

    pub fn bit_or(p0: i64, p1: i64) -> i64 {
        core::ops::BitOr::bitor(p0, p1)
    }

    pub fn bit_xor(p0: i64, p1: i64) -> i64 {
        core::ops::BitXor::bitxor(p0, p1)
    }

    pub fn bit_not(p0: i64) -> i64 {
        core::ops::Not::not(p0)
    }

    pub fn shift_left(p0: i64, p1: u32) -> Option<i64> {
        i64::checked_shl(p0, p1)
    }

    pub fn shift_right(p0: i64, p1: u32) -> Option<i64> {
        i64::checked_shr(p0, p1)
    }

    pub fn convert(p0: i128) -> Option<i64> {
        i64::try_from(p0).ok()
    }
}

pub fn checked_neg_i64(p0: i64) -> Option<i64> {
    i64::checked_neg(p0)
}
use core::str;

use std::mem;

use std::rc::Rc;

#[derive(Clone)]
pub struct Str(Rc<str>);

impl Str {
    pub fn lit(text: &str) -> Str { Str(Rc::from(text)) }
    pub fn text(&self) -> &str { &self.0 }
    pub fn length(&self) -> u64 { chars(&self.0) }
    pub fn utf8_encode(&self) -> Bytes { tick(self.0.len() as u64); Bytes::lit(self.0.as_bytes()) }
    pub fn split_exact(&self, delimiter: &Str, maximum: u32) -> Option<List<Str>> { if delimiter.0.is_empty() { return None; }; chars(&self.0); let mut fields: Vec<Str> = Vec::new(); for piece in self.0.split(&*delimiter.0) { fields.push(Str::lit(piece)); }; if fields.len() as u128 > u128::from(maximum) { return None; }; Some(List::onto(fields, List::nil())) }
    pub fn join(texts: List<Str>, delimiter: &Str) -> Str { let mut out = String::new(); let mut first = true; let mut cursor = &texts; while let Repr::Cell(cell) = &cursor.0 { tick(1); if !first { chars(&delimiter.0); out.push_str(&delimiter.0); }; first = false; chars(&cell.head.0); out.push_str(&cell.head.0); cursor = &cell.tail; }; match &cursor.0 { Repr::Run { buffer, len } => { for text in buffer[..*len].iter().rev() { tick(1); if !first { chars(&delimiter.0); out.push_str(&delimiter.0); }; first = false; chars(&text.0); out.push_str(&text.0); } }, _ => { }, }; Str::lit(&out) }
    pub fn parse_int(text: &Str) -> Option<Option<i64>> { match canonical_decimal(&text.0) { None => Some(None), Some(Some(n)) => match i64::try_from(n) { Ok(value) => Some(Some(value)), Err(_) => None, }, Some(None) => None, } }
    pub fn format_u8(a: u8) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_u8(text: &Str) -> Option<u8> { match canonical_decimal(&text.0) { Some(Some(n)) => u8::try_from(n).ok(), _ => None, } }
    pub fn format_u16(a: u16) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_u16(text: &Str) -> Option<u16> { match canonical_decimal(&text.0) { Some(Some(n)) => u16::try_from(n).ok(), _ => None, } }
    pub fn format_u32(a: u32) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_u32(text: &Str) -> Option<u32> { match canonical_decimal(&text.0) { Some(Some(n)) => u32::try_from(n).ok(), _ => None, } }
    pub fn format_u64(a: u64) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_u64(text: &Str) -> Option<u64> { match canonical_decimal(&text.0) { Some(Some(n)) => u64::try_from(n).ok(), _ => None, } }
    pub fn format_i8(a: i8) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_i8(text: &Str) -> Option<i8> { match canonical_decimal(&text.0) { Some(Some(n)) => i8::try_from(n).ok(), _ => None, } }
    pub fn format_i16(a: i16) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_i16(text: &Str) -> Option<i16> { match canonical_decimal(&text.0) { Some(Some(n)) => i16::try_from(n).ok(), _ => None, } }
    pub fn format_i32(a: i32) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_i32(text: &Str) -> Option<i32> { match canonical_decimal(&text.0) { Some(Some(n)) => i32::try_from(n).ok(), _ => None, } }
    pub fn format_i64(a: i64) -> Str { let text = a.to_string(); tick(text.len() as u64); Str::lit(&text) }
    pub fn parse_i64(text: &Str) -> Option<i64> { match canonical_decimal(&text.0) { Some(Some(n)) => i64::try_from(n).ok(), _ => None, } }
}

#[derive(Clone)]
pub struct Bytes(Rc<[u8]>);

impl Bytes {
    pub fn lit(octets: &[u8]) -> Bytes { Bytes(Rc::from(octets)) }
    pub fn octets(&self) -> &[u8] { &self.0 }
    pub fn append(a: Bytes, b: Bytes) -> Bytes { tick((a.0.len() + b.0.len()) as u64); let mut out = Vec::with_capacity(a.0.len() + b.0.len()); out.extend_from_slice(&a.0); out.extend_from_slice(&b.0); Bytes(Rc::from(out)) }
    pub fn length(&self) -> u64 { self.0.len() as u64 }
    pub fn index(&self, i: u64) -> Option<u8> { match usize::try_from(i) { Ok(at) => self.0.get(at).copied(), Err(_) => None, } }
    pub fn slice(&self, start: u64, count: u64) -> Option<Bytes> { let end = u128::from(start) + u128::from(count); if end > self.0.len() as u128 { return None; }; tick(count); Some(Bytes::lit(&self.0[start as usize..end as usize])) }
    pub fn utf8_decode(&self) -> Option<Str> { tick(self.0.len() as u64); match str::from_utf8(&self.0) { Ok(text) => Some(Str::lit(text)), Err(_) => None, } }
    pub fn compare(&self, other: &Bytes) -> Ordering { tick(1 + self.0.len().min(other.0.len()) as u64); self.0.cmp(&other.0) }
}

pub struct Node<T> { head: T, tail: List<T> }

pub enum Repr<T> { Nil, Run { buffer: Rc<Vec<T>>, len: usize }, Cell(Rc<Node<T>>) }

pub struct List<T>(Repr<T>);

impl<T> Clone for List<T> {
    fn clone(&self) -> Self { List(match &self.0 { Repr::Nil => Repr::Nil, Repr::Run { buffer, len } => Repr::Run { buffer: buffer.clone(), len: *len }, Repr::Cell(cell) => Repr::Cell(cell.clone()), }) }
}

impl<T> List<T> {
    fn take(&mut self) -> Repr<T> { mem::replace(&mut self.0, Repr::Nil) }
}

impl<T> Drop for Node<T> {
    fn drop(&mut self) { let mut next = match self.tail.take() { Repr::Cell(cell) => Some(cell), _ => None, }; while let Some(cell) = next { match Rc::try_unwrap(cell) { Ok(mut node) => next = match node.tail.take() { Repr::Cell(cell) => Some(cell), _ => None, }, Err(_) => break, } } }
}

impl<T: Clone> List<T> {
    pub fn nil() -> Self { List(Repr::Nil) }
    pub fn cons(head: T, mut tail: List<T>) -> Self { List(match tail.take() { Repr::Nil => { let mut buffer = Vec::with_capacity(16); buffer.push(head); Repr::Run { buffer: Rc::new(buffer), len: 1 } }, Repr::Run { mut buffer, len } => { match Rc::get_mut(&mut buffer) { Some(cells) => { cells.truncate(len); cells.push(head); Repr::Run { buffer, len: len + 1 } }, None => Repr::Cell(Rc::new(Node { head, tail: List(Repr::Run { buffer, len }) })), } }, rest => Repr::Cell(Rc::new(Node { head, tail: List(rest) })), }) }
    pub fn uncons(&self) -> Option<(T, List<T>)> { match &self.0 { Repr::Nil => None, Repr::Run { buffer, len } => { let head = buffer[len - 1].clone(); Some((head, List(if *len == 1 { Repr::Nil } else { Repr::Run { buffer: buffer.clone(), len: len - 1 } }))) }, Repr::Cell(cell) => Some((cell.head.clone(), cell.tail.clone())), } }
    pub fn length(&self) -> u64 { let mut count = 0; let mut cursor = self; while let Repr::Cell(cell) = &cursor.0 { tick(1); count += 1; cursor = &cell.tail; }; match &cursor.0 { Repr::Run { buffer, len } => { for _ in buffer[..*len].iter().rev() { tick(1); count += 1; } }, _ => { }, }; count }
    pub fn append(a: List<T>, b: List<T>) -> List<T> { List::onto(a.items(), b) }
    pub fn index(&self, i: u64) -> Option<T> { let mut position = 0; let mut cursor = self; while let Repr::Cell(cell) = &cursor.0 { tick(1); if position == i { return Some(cell.head.clone()); }; position += 1; cursor = &cell.tail; }; match &cursor.0 { Repr::Run { buffer, len } => { for item in buffer[..*len].iter().rev() { tick(1); if position == i { return Some(item.clone()); }; position += 1; } }, _ => { }, }; None }
    pub fn slice(&self, start: u64, count: u64) -> Option<List<T>> { let end = u128::from(start) + u128::from(count); let mut part = Vec::new(); let mut position: u128 = 0; let mut cursor = self; while let Repr::Cell(cell) = &cursor.0 { tick(1); if position >= end { return Some(List::onto(part, List::nil())); }; if position >= u128::from(start) { part.push(cell.head.clone()); }; position += 1; cursor = &cell.tail; }; match &cursor.0 { Repr::Run { buffer, len } => { for item in buffer[..*len].iter().rev() { tick(1); if position >= end { return Some(List::onto(part, List::nil())); }; if position >= u128::from(start) { part.push(item.clone()); }; position += 1; } }, _ => { }, }; if position < end { None } else { Some(List::onto(part, List::nil())) } }
    fn items(&self) -> Vec<T> { let mut out = Vec::new(); let mut cursor = self; while let Repr::Cell(cell) = &cursor.0 { tick(1); out.push(cell.head.clone()); cursor = &cell.tail; }; match &cursor.0 { Repr::Run { buffer, len } => { for item in buffer[..*len].iter().rev() { tick(1); out.push(item.clone()); } }, _ => { }, }; out }
    fn onto(mut items: Vec<T>, tail: List<T>) -> List<T> { let mut out = tail; while let Some(item) = items.pop() { tick(1); out = List::cons(item, out); }; out }
}

pub fn chars(text: &str) -> u64 { let mut count = 0; for _ in text.chars() { tick(1); count += 1; }; count }

impl Same for Str {
    fn same(&self, other: &Self) -> bool { let mut left = self.0.chars(); let mut right = other.0.chars(); loop { tick(1); match (left.next(), right.next()) { (None, None) => return true, (a, b) if a != b => return false, _ => { }, } } }
}

impl Same for Bytes {
    fn same(&self, other: &Self) -> bool { tick(1 + self.0.len().min(other.0.len()) as u64); self.0 == other.0 }
}

impl Key for Str {
    fn key(&self, other: &Self) -> Ordering { let mut left = self.0.chars(); let mut right = other.0.chars(); loop { tick(1); match (left.next(), right.next()) { (None, None) => return Ordering::Equal, (None, Some(_)) => return Ordering::Less, (Some(_), None) => return Ordering::Greater, (Some(a), Some(b)) => match a.cmp(&b) { Ordering::Equal => { }, decided => return decided, }, } } }
}

pub fn canonical_decimal(text: &str) -> Option<Option<i128>> { let digits = match text.strip_prefix('-') { Some(rest) => rest, None => text, }; let mut canonical = !digits.is_empty() && (digits == "0" || !digits.starts_with('0')) && text != "-0"; for c in digits.chars() { tick(1); canonical = canonical && c.is_ascii_digit(); }; if !canonical { return None; }; Some(text.parse::<i128>().ok()) }

pub fn append_list<T: Clone>(p0: List<T>, p1: List<T>) -> List<T> {
    List::append(p0, p1)
}

pub fn length_list<T: Clone>(p0: List<T>) -> u64 {
    List::length(&p0)
}

pub fn index_list<T: Clone>(p0: List<T>, p1: u64) -> Option<T> {
    List::index(&p0, p1)
}

pub fn slice_list<T: Clone>(p0: List<T>, p1: u64, p2: u64) -> Option<List<T>> {
    List::slice(&p0, p1, p2)
}

pub fn append_bytes(p0: Bytes, p1: Bytes) -> Bytes {
    Bytes::append(p0, p1)
}

pub fn length_bytes(p0: Bytes) -> u64 {
    Bytes::length(&p0)
}

pub fn length_string(p0: Str) -> u64 {
    Str::length(&p0)
}

pub fn index_bytes(p0: Bytes, p1: u64) -> Option<u8> {
    Bytes::index(&p0, p1)
}

pub fn slice_bytes(p0: Bytes, p1: u64, p2: u64) -> Option<Bytes> {
    Bytes::slice(&p0, p1, p2)
}

pub fn utf8_encode(p0: Str) -> Bytes {
    Str::utf8_encode(&p0)
}

pub fn utf8_decode(p0: Bytes) -> Option<Str> {
    Bytes::utf8_decode(&p0)
}

pub fn compare_bytes(p0: Bytes, p1: Bytes) -> Ordering {
    Bytes::compare(&p0, &p1)
}

pub fn split_exact(p0: Str, p1: Str, p2: u32) -> Option<List<Str>> {
    Str::split_exact(&p0, &p1, p2)
}

pub fn join(p0: List<Str>, p1: Str) -> Str {
    Str::join(p0, &p1)
}

pub fn format_u8(p0: u8) -> Str {
    Str::format_u8(p0)
}

pub fn parse_u8(p0: Str) -> Option<u8> {
    Str::parse_u8(&p0)
}

pub fn format_u16(p0: u16) -> Str {
    Str::format_u16(p0)
}

pub fn parse_u16(p0: Str) -> Option<u16> {
    Str::parse_u16(&p0)
}

pub fn format_u32(p0: u32) -> Str {
    Str::format_u32(p0)
}

pub fn parse_u32(p0: Str) -> Option<u32> {
    Str::parse_u32(&p0)
}

pub fn format_u64(p0: u64) -> Str {
    Str::format_u64(p0)
}

pub fn parse_u64(p0: Str) -> Option<u64> {
    Str::parse_u64(&p0)
}

pub fn format_i8(p0: i8) -> Str {
    Str::format_i8(p0)
}

pub fn parse_i8(p0: Str) -> Option<i8> {
    Str::parse_i8(&p0)
}

pub fn format_i16(p0: i16) -> Str {
    Str::format_i16(p0)
}

pub fn parse_i16(p0: Str) -> Option<i16> {
    Str::parse_i16(&p0)
}

pub fn format_i32(p0: i32) -> Str {
    Str::format_i32(p0)
}

pub fn parse_i32(p0: Str) -> Option<i32> {
    Str::parse_i32(&p0)
}

pub fn format_i64(p0: i64) -> Str {
    Str::format_i64(p0)
}

pub fn parse_i64(p0: Str) -> Option<i64> {
    Str::parse_i64(&p0)
}

pub fn parse_int(p0: Str) -> R<Option<i64>> {
    match Str::parse_int(&p0) {
        Some(v0) => {
            Ok(v0)
        }
        None => {
            Err::<Option<i64>, Overflow>(Overflow)
        }
    }
}

pub fn format_int(p0: i64) -> Str {
    Str::format_i64(p0)
}

#[derive(Clone)]
pub enum Fn0 {
    F10(Bytes),
}

impl Fn0 {
    pub fn apply(&self, p0: List<List<i64>>, p1: u64) -> R<List<List<i64>>> {
        match self {
            Fn0::F10(k0) => f10(k0.clone(), p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn1 {
    F13,
}

impl Fn1 {
    pub fn apply(&self, p0: ((i64, u64), u64), p1: i64) -> R<((i64, u64), u64)> {
        match self {
            Fn1::F13 => f13(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn2 {
    F24,
    F85(i64, i64, i64),
    F87,
    F88,
}

impl Fn2 {
    pub fn apply(&self, p0: List<List<i64>>, p1: List<i64>) -> R<List<List<i64>>> {
        match self {
            Fn2::F24 => Ok(f24(p0, p1)),
            Fn2::F85(k0, k1, k2) => f85(*k0, *k1, *k2, p0, p1),
            Fn2::F87 => f87(p0, p1),
            Fn2::F88 => Ok(f88(p0, p1)),
        }
    }
}

#[derive(Clone)]
pub enum Fn3 {
    F33,
}

impl Fn3 {
    pub fn apply(&self, p0: (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))), p1: List<i64>) -> (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))) {
        match self {
            Fn3::F33 => f33(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn4 {
    F43(Bytes, u64),
}

impl Fn4 {
    pub fn apply(&self, p0: List<i64>, p1: u64) -> R<List<i64>> {
        match self {
            Fn4::F43(k0, k1) => f43(k0.clone(), *k1, p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn5 {
    F45,
}

impl Fn5 {
    pub fn apply(&self, p0: List<i64>, p1: List<List<i64>>) -> List<i64> {
        match self {
            Fn5::F45 => f45(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn6 {
    F48,
    F54,
    F55,
    F69,
}

impl Fn6 {
    pub fn apply(&self, p0: List<List<List<i64>>>, p1: List<List<i64>>) -> R<List<List<List<i64>>>> {
        match self {
            Fn6::F48 => f48(p0, p1),
            Fn6::F54 => f54(p0, p1),
            Fn6::F55 => f55(p0, p1),
            Fn6::F69 => Ok(f69(p0, p1)),
        }
    }
}

#[derive(Clone)]
pub enum Fn7 {
    F63,
    F100(i64, i64, i64),
}

impl Fn7 {
    pub fn apply(&self, p0: List<i64>, p1: i64) -> R<List<i64>> {
        match self {
            Fn7::F63 => Ok(f63(p0, p1)),
            Fn7::F100(k0, k1, k2) => f100(*k0, *k1, *k2, p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn8 {
    F66,
}

impl Fn8 {
    pub fn apply(&self, p0: (List<i64>, i64), p1: i64) -> R<(List<i64>, i64)> {
        match self {
            Fn8::F66 => f66(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn9 {
    F82,
}

impl Fn9 {
    pub fn apply(&self, p0: List<i64>, p1: List<i64>) -> List<i64> {
        match self {
            Fn9::F82 => f82(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn10 {
    F84,
    F89,
}

impl Fn10 {
    pub fn apply(&self, p0: ((List<i64>, i64), List<List<i64>>), p1: List<i64>) -> R<((List<i64>, i64), List<List<i64>>)> {
        match self {
            Fn10::F84 => f84(p0, p1),
            Fn10::F89 => f89(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn11 {
    F94(i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64),
}

impl Fn11 {
    pub fn apply(&self, p0: ((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>))), p1: List<i64>) -> R<((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)))> {
        match self {
            Fn11::F94(k0, k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12, k13, k14, k15, k16, k17, k18, k19, k20, k21, k22, k23, k24) => f94(*k0, *k1, *k2, *k3, *k4, *k5, *k6, *k7, *k8, *k9, *k10, *k11, *k12, *k13, *k14, *k15, *k16, *k17, *k18, *k19, *k20, *k21, *k22, *k23, *k24, p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn12 {
    F97,
}

impl Fn12 {
    pub fn apply(&self, p0: (List<i64>, List<i64>), p1: i64) -> (List<i64>, List<i64>) {
        match self {
            Fn12::F97 => f97(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn13 {
    F99,
    F102,
}

impl Fn13 {
    pub fn apply(&self, p0: ((i64, i64), List<i64>), p1: i64) -> R<((i64, i64), List<i64>)> {
        match self {
            Fn13::F99 => f99(p0, p1),
            Fn13::F102 => f102(p0, p1),
        }
    }
}

#[derive(Clone)]
pub enum Fn14 {
    F104(i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64),
}

impl Fn14 {
    pub fn apply(&self, p0: ((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))))), p1: i64) -> R<((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))))> {
        match self {
            Fn14::F104(k0, k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12, k13, k14, k15, k16, k17, k18, k19, k20, k21, k22, k23, k24) => f104(*k0, *k1, *k2, *k3, *k4, *k5, *k6, *k7, *k8, *k9, *k10, *k11, *k12, *k13, *k14, *k15, *k16, *k17, *k18, *k19, *k20, *k21, *k22, *k23, *k24, p0, p1),
        }
    }
}

pub fn f0(v0: Bytes) -> R<Result<u64, (bool, bool)>> {
    let v1: Bytes = v0;
    if f1(v1.clone()) {
        let v2: u64 = f2(v1)?;
        Ok(Ok::<u64, (bool, bool)>(v2))
    } else {
        Ok(Err::<u64, (bool, bool)>((false, false)))
    }
}

pub fn f1(v0: Bytes) -> bool {
    let a2 = {
        let a1 = v0;
        length_bytes(a1)
    };
    let a3 = 784u64;
    nat_eq(a2, a3)
}

pub fn f2(v0: Bytes) -> R<u64> {
    f3(v0)
}

pub fn f3(v0: Bytes) -> R<u64> {
    let a6 = 9u64;
    let a7 = {
        let a4 = 9u64;
        let a5 = f4(f5(v0)?)?;
        nat_sub(a4, a5)
    };
    Ok(nat_sub(a6, a7))
}

pub fn f4(v0: List<List<i64>>) -> R<u64> {
    f6(f7(v0)?)
}

pub fn f5(v0: Bytes) -> R<List<List<i64>>> {
    f8(f9(Fn0::F10(v0), List::<List<i64>>::nil(), f11())?)
}

pub fn f6(v0: List<i64>) -> R<u64> {
    let (_, h8) = {
        let (h9, _) = f12(Fn1::F13, ((-1i64, 0u64), 0u64), v0)?;
        h9
    };
    Ok(h8)
}

pub fn f7(v0: List<List<i64>>) -> R<List<i64>> {
    let v1: List<i64> = f14(v0)?;
    let v2: List<List<i64>> = f15(f16())?;
    let v3: List<i64> = f17();
    let v4: List<i64> = f18();
    Ok(List::cons(f19(v1.clone(), f20(v2.clone(), 0u64), f21(v3.clone(), 0u64), f22(v4.clone(), 0u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 1u64), f21(v3.clone(), 1u64), f22(v4.clone(), 1u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 2u64), f21(v3.clone(), 2u64), f22(v4.clone(), 2u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 3u64), f21(v3.clone(), 3u64), f22(v4.clone(), 3u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 4u64), f21(v3.clone(), 4u64), f22(v4.clone(), 4u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 5u64), f21(v3.clone(), 5u64), f22(v4.clone(), 5u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 6u64), f21(v3.clone(), 6u64), f22(v4.clone(), 6u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 7u64), f21(v3.clone(), 7u64), f22(v4.clone(), 7u64)?)?, List::cons(f19(v1.clone(), f20(v2.clone(), 8u64), f21(v3.clone(), 8u64), f22(v4.clone(), 8u64)?)?, List::cons(f19(v1, f20(v2, 9u64), f21(v3, 9u64), f22(v4, 9u64)?)?, List::<i64>::nil())))))))))))
}

pub fn f8(v0: List<List<i64>>) -> R<List<List<i64>>> {
    f23(Fn2::F24, List::<List<i64>>::nil(), v0)
}

pub fn f9(v0: Fn0, p13: List<List<i64>>, p14: List<u64>) -> R<List<List<i64>>> {
    let m12 = (p13, p14);
    {
        let mut m12 = m12;
        loop {
            let step = {
                let (v1, v2) = m12;
                let m10 = v2;
                match m10.uncons() {
                    None => {
                        Err::<(List<List<i64>>, List<u64>), R<List<List<i64>>>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<List<i64>>, List<u64>), R<List<List<i64>>>>(({
                            let c11: Fn0 = v0.clone();
                            c11.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m12 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f10(v0: Bytes, v1: List<List<i64>>, v2: u64) -> R<List<List<i64>>> {
    Ok(List::cons(f25(v0, v2)?, v1))
}

pub fn f11() -> List<u64> {
    List::cons(0u64, List::cons(1u64, List::cons(2u64, List::cons(3u64, List::cons(4u64, List::cons(5u64, List::cons(6u64, List::cons(7u64, List::cons(8u64, List::cons(9u64, List::cons(10u64, List::cons(11u64, List::cons(12u64, List::cons(13u64, List::cons(14u64, List::cons(15u64, List::cons(16u64, List::cons(17u64, List::cons(18u64, List::cons(19u64, List::cons(20u64, List::cons(21u64, List::cons(22u64, List::cons(23u64, List::cons(24u64, List::cons(25u64, List::cons(26u64, List::cons(27u64, List::<u64>::nil()))))))))))))))))))))))))))))
}

pub fn f12(v0: Fn1, p18: ((i64, u64), u64), p19: List<i64>) -> R<((i64, u64), u64)> {
    let m17 = (p18, p19);
    {
        let mut m17 = m17;
        loop {
            let step = {
                let (v1, v2) = m17;
                let m15 = v2;
                match m15.uncons() {
                    None => {
                        Err::<(((i64, u64), u64), List<i64>), R<((i64, u64), u64)>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(((i64, u64), u64), List<i64>), R<((i64, u64), u64)>>(({
                            let c16: Fn1 = v0.clone();
                            c16.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m17 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f13(v0: ((i64, u64), u64), v1: i64) -> R<((i64, u64), u64)> {
    let v2: i64 = {
        let (h20, _) = {
            let (h21, _) = v0;
            h21
        };
        h20
    };
    let v3: u64 = {
        let (_, h22) = {
            let (h23, _) = v0;
            h23
        };
        h22
    };
    let v4: u64 = {
        let (_, h24) = v0;
        h24
    };
    let v5: bool = {
        let m27 = {
            let a25 = v2;
            let a26 = v1;
            compare(a25, a26)
        };
        match m27 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        }
    };
    Ok(((if v5 {
        v1
    } else {
        v2
    }, if v5 {
        v4
    } else {
        v3
    }), {
        let a28 = v4;
        let a29 = 1u64;
        nat_add(a28, a29)?
    }))
}

pub fn f14(v0: List<List<i64>>) -> R<List<i64>> {
    Ok(f26(f27(f28(f29(f30(f31(v0)?)?)?)?)?))
}

pub fn f15(v0: List<List<i64>>) -> R<List<List<i64>>> {
    let v1: (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))) = f32(Fn3::F33, (((List::<i64>::nil(), List::<i64>::nil()), (List::<i64>::nil(), (List::<i64>::nil(), List::<i64>::nil()))), ((List::<i64>::nil(), List::<i64>::nil()), (List::<i64>::nil(), (List::<i64>::nil(), List::<i64>::nil())))), v0);
    let v2: ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))) = {
        let (h30, _) = v1;
        h30
    };
    let v3: (List<i64>, List<i64>) = {
        let (h31, _) = v2;
        h31
    };
    let v4: (List<i64>, (List<i64>, List<i64>)) = {
        let (_, h32) = v2;
        h32
    };
    let v5: (List<i64>, List<i64>) = {
        let (_, h33) = v4;
        h33
    };
    let v6: ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))) = {
        let (_, h34) = v1;
        h34
    };
    let v7: (List<i64>, List<i64>) = {
        let (h35, _) = v6;
        h35
    };
    let v8: (List<i64>, (List<i64>, List<i64>)) = {
        let (_, h36) = v6;
        h36
    };
    let v9: (List<i64>, List<i64>) = {
        let (_, h37) = v8;
        h37
    };
    Ok(List::cons(f34({
        let (h38, _) = v3;
        h38
    })?, List::cons(f34({
        let (_, h39) = v3;
        h39
    })?, List::cons(f34({
        let (h40, _) = v4;
        h40
    })?, List::cons(f34({
        let (h41, _) = v5;
        h41
    })?, List::cons(f34({
        let (_, h42) = v5;
        h42
    })?, List::cons(f34({
        let (h43, _) = v7;
        h43
    })?, List::cons(f34({
        let (_, h44) = v7;
        h44
    })?, List::cons(f34({
        let (h45, _) = v8;
        h45
    })?, List::cons(f34({
        let (h46, _) = v9;
        h46
    })?, List::cons(f34({
        let (_, h47) = v9;
        h47
    })?, List::<List<i64>>::nil())))))))))))
}

pub fn f16() -> List<List<i64>> {
    let a60 = {
        let a52 = {
            let a48 = List::cons(List::cons(16i64, List::cons(27i64, List::cons(14i64, List::cons(27i64, List::cons(-16i64, List::cons(-21i64, List::cons(-6i64, List::cons(-16i64, List::cons(-16i64, List::cons(6i64, List::<i64>::nil())))))))))), List::cons(List::cons(-8i64, List::cons(30i64, List::cons(24i64, List::cons(-26i64, List::cons(34i64, List::cons(-42i64, List::cons(73i64, List::cons(10i64, List::cons(-18i64, List::cons(-62i64, List::<i64>::nil())))))))))), List::cons(List::cons(-33i64, List::cons(21i64, List::cons(15i64, List::cons(-2i64, List::cons(38i64, List::cons(-84i64, List::cons(0i64, List::cons(-2i64, List::cons(3i64, List::cons(-51i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(5i64, List::cons(47i64, List::cons(37i64, List::cons(-12i64, List::cons(3i64, List::cons(-18i64, List::cons(-14i64, List::cons(6i64, List::cons(0i64, List::<i64>::nil())))))))))), List::cons(List::cons(-26i64, List::cons(26i64, List::cons(18i64, List::cons(21i64, List::cons(-11i64, List::cons(-5i64, List::cons(19i64, List::cons(-14i64, List::cons(9i64, List::cons(-29i64, List::<i64>::nil())))))))))), List::cons(List::cons(-29i64, List::cons(23i64, List::cons(-29i64, List::cons(-18i64, List::cons(76i64, List::cons(6i64, List::cons(-28i64, List::cons(34i64, List::cons(-11i64, List::cons(-83i64, List::<i64>::nil())))))))))), List::cons(List::cons(56i64, List::cons(39i64, List::cons(68i64, List::cons(27i64, List::cons(-45i64, List::cons(-87i64, List::cons(-64i64, List::cons(-4i64, List::cons(-14i64, List::cons(8i64, List::<i64>::nil())))))))))), List::cons(List::cons(65i64, List::cons(-51i64, List::cons(67i64, List::cons(5i64, List::cons(13i64, List::cons(-125i64, List::cons(-11i64, List::cons(8i64, List::cons(-4i64, List::cons(24i64, List::<i64>::nil())))))))))), List::cons(List::cons(-22i64, List::cons(6i64, List::cons(-1i64, List::cons(39i64, List::cons(-5i64, List::cons(-5i64, List::cons(23i64, List::cons(-8i64, List::cons(6i64, List::cons(4i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(-11i64, List::cons(-26i64, List::cons(24i64, List::cons(-28i64, List::cons(65i64, List::cons(-30i64, List::cons(28i64, List::cons(-15i64, List::cons(-29i64, List::<i64>::nil())))))))))), List::cons(List::cons(-6i64, List::cons(9i64, List::cons(32i64, List::cons(9i64, List::cons(-27i64, List::cons(82i64, List::cons(13i64, List::cons(-74i64, List::cons(5i64, List::cons(-39i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(-89i64, List::cons(-62i64, List::cons(53i64, List::cons(-86i64, List::cons(106i64, List::cons(96i64, List::cons(-18i64, List::cons(19i64, List::cons(-19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-7i64, List::cons(-25i64, List::cons(0i64, List::cons(-1i64, List::cons(-17i64, List::cons(4i64, List::cons(-12i64, List::cons(-11i64, List::cons(9i64, List::cons(10i64, List::<i64>::nil())))))))))), List::cons(List::cons(31i64, List::cons(24i64, List::cons(-32i64, List::cons(2i64, List::cons(10i64, List::cons(3i64, List::cons(-12i64, List::cons(18i64, List::cons(-26i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(-57i64, List::cons(-7i64, List::cons(-26i64, List::cons(127i64, List::cons(-12i64, List::cons(96i64, List::cons(28i64, List::cons(-34i64, List::cons(9i64, List::cons(-45i64, List::<i64>::nil())))))))))), List::cons(List::cons(-82i64, List::cons(9i64, List::cons(-4i64, List::cons(65i64, List::cons(-36i64, List::cons(15i64, List::cons(46i64, List::cons(-49i64, List::cons(29i64, List::cons(-34i64, List::<i64>::nil())))))))))), List::cons(List::cons(-21i64, List::cons(1i64, List::cons(37i64, List::cons(30i64, List::cons(-5i64, List::cons(-52i64, List::cons(4i64, List::cons(11i64, List::cons(-16i64, List::cons(17i64, List::<i64>::nil())))))))))), List::cons(List::cons(-23i64, List::cons(12i64, List::cons(-13i64, List::cons(2i64, List::cons(-34i64, List::cons(21i64, List::cons(-31i64, List::cons(61i64, List::cons(-25i64, List::cons(1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-36i64, List::cons(-22i64, List::cons(15i64, List::cons(59i64, List::cons(-24i64, List::cons(16i64, List::cons(-12i64, List::cons(23i64, List::cons(13i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-7i64, List::cons(19i64, List::cons(8i64, List::cons(-8i64, List::cons(13i64, List::cons(16i64, List::cons(23i64, List::cons(-11i64, List::cons(1i64, List::cons(13i64, List::<i64>::nil())))))))))), List::cons(List::cons(-4i64, List::cons(-16i64, List::cons(40i64, List::cons(44i64, List::cons(-21i64, List::cons(-70i64, List::cons(-45i64, List::cons(29i64, List::cons(-8i64, List::cons(0i64, List::<i64>::nil())))))))))), List::cons(List::cons(-6i64, List::cons(55i64, List::cons(49i64, List::cons(38i64, List::cons(-67i64, List::cons(-33i64, List::cons(-84i64, List::cons(127i64, List::cons(-5i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(10i64, List::cons(-62i64, List::cons(11i64, List::cons(-60i64, List::cons(-49i64, List::cons(59i64, List::cons(-17i64, List::cons(61i64, List::cons(-15i64, List::cons(-10i64, List::<i64>::nil())))))))))), List::cons(List::cons(15i64, List::cons(-27i64, List::cons(-79i64, List::cons(-26i64, List::cons(-12i64, List::cons(94i64, List::cons(28i64, List::cons(6i64, List::cons(-1i64, List::cons(18i64, List::<i64>::nil())))))))))), List::cons(List::cons(-31i64, List::cons(-46i64, List::cons(28i64, List::cons(45i64, List::cons(17i64, List::cons(31i64, List::cons(-9i64, List::cons(51i64, List::cons(-13i64, List::cons(-30i64, List::<i64>::nil())))))))))), List::cons(List::cons(-24i64, List::cons(-1i64, List::cons(-26i64, List::cons(-13i64, List::cons(30i64, List::cons(51i64, List::cons(-16i64, List::cons(-20i64, List::cons(3i64, List::cons(56i64, List::<i64>::nil())))))))))), List::cons(List::cons(-25i64, List::cons(-63i64, List::cons(-42i64, List::cons(-21i64, List::cons(95i64, List::cons(-54i64, List::cons(32i64, List::cons(-40i64, List::cons(19i64, List::cons(-2i64, List::<i64>::nil())))))))))), List::cons(List::cons(-6i64, List::cons(-20i64, List::cons(107i64, List::cons(36i64, List::cons(21i64, List::cons(-18i64, List::cons(37i64, List::cons(45i64, List::cons(6i64, List::cons(-127i64, List::<i64>::nil())))))))))), List::cons(List::cons(-34i64, List::cons(76i64, List::cons(-23i64, List::cons(62i64, List::cons(35i64, List::cons(18i64, List::cons(-42i64, List::cons(27i64, List::cons(-24i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(2i64, List::cons(38i64, List::cons(8i64, List::cons(17i64, List::cons(-8i64, List::cons(5i64, List::cons(-9i64, List::cons(-83i64, List::cons(-7i64, List::cons(17i64, List::<i64>::nil())))))))))), List::cons(List::cons(46i64, List::cons(-9i64, List::cons(16i64, List::cons(-9i64, List::cons(-13i64, List::cons(0i64, List::cons(6i64, List::cons(-53i64, List::cons(10i64, List::cons(-48i64, List::<i64>::nil())))))))))), List::cons(List::cons(-13i64, List::cons(55i64, List::cons(108i64, List::cons(-63i64, List::cons(57i64, List::cons(-80i64, List::cons(-11i64, List::cons(7i64, List::cons(-10i64, List::cons(-24i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            let a49 = List::cons(List::cons(6i64, List::cons(-29i64, List::cons(2i64, List::cons(-9i64, List::cons(-4i64, List::cons(-33i64, List::cons(8i64, List::cons(1i64, List::cons(-4i64, List::cons(-20i64, List::<i64>::nil())))))))))), List::cons(List::cons(7i64, List::cons(-43i64, List::cons(25i64, List::cons(14i64, List::cons(4i64, List::cons(-34i64, List::cons(-35i64, List::cons(42i64, List::cons(15i64, List::cons(-2i64, List::<i64>::nil())))))))))), List::cons(List::cons(21i64, List::cons(-4i64, List::cons(-2i64, List::cons(25i64, List::cons(-55i64, List::cons(-24i64, List::cons(-25i64, List::cons(37i64, List::cons(31i64, List::cons(42i64, List::<i64>::nil())))))))))), List::cons(List::cons(30i64, List::cons(22i64, List::cons(-42i64, List::cons(-24i64, List::cons(-10i64, List::cons(7i64, List::cons(-7i64, List::cons(-15i64, List::cons(-2i64, List::cons(6i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(15i64, List::cons(46i64, List::cons(14i64, List::cons(-27i64, List::cons(12i64, List::cons(-28i64, List::cons(70i64, List::cons(7i64, List::cons(-11i64, List::<i64>::nil())))))))))), List::cons(List::cons(-48i64, List::cons(40i64, List::cons(82i64, List::cons(65i64, List::cons(-45i64, List::cons(-1i64, List::cons(-86i64, List::cons(58i64, List::cons(10i64, List::cons(-46i64, List::<i64>::nil())))))))))), List::cons(List::cons(33i64, List::cons(-53i64, List::cons(37i64, List::cons(39i64, List::cons(-56i64, List::cons(5i64, List::cons(-21i64, List::cons(57i64, List::cons(-25i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(4i64, List::cons(-13i64, List::cons(-2i64, List::cons(-55i64, List::cons(-55i64, List::cons(93i64, List::cons(70i64, List::cons(4i64, List::cons(-24i64, List::cons(0i64, List::<i64>::nil())))))))))), List::cons(List::cons(-54i64, List::cons(7i64, List::cons(29i64, List::cons(47i64, List::cons(44i64, List::cons(20i64, List::cons(-49i64, List::cons(56i64, List::cons(30i64, List::cons(-63i64, List::<i64>::nil())))))))))), List::cons(List::cons(-115i64, List::cons(-93i64, List::cons(-29i64, List::cons(48i64, List::cons(86i64, List::cons(93i64, List::cons(-127i64, List::cons(-12i64, List::cons(-3i64, List::cons(103i64, List::<i64>::nil())))))))))), List::cons(List::cons(47i64, List::cons(-40i64, List::cons(2i64, List::cons(60i64, List::cons(8i64, List::cons(36i64, List::cons(-25i64, List::cons(16i64, List::cons(-15i64, List::cons(-8i64, List::<i64>::nil())))))))))), List::cons(List::cons(23i64, List::cons(25i64, List::cons(0i64, List::cons(3i64, List::cons(-21i64, List::cons(39i64, List::cons(17i64, List::cons(-1i64, List::cons(-10i64, List::cons(-31i64, List::<i64>::nil())))))))))), List::cons(List::cons(16i64, List::cons(48i64, List::cons(2i64, List::cons(4i64, List::cons(16i64, List::cons(11i64, List::cons(15i64, List::cons(-44i64, List::cons(5i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(13i64, List::cons(-47i64, List::cons(-31i64, List::cons(59i64, List::cons(-38i64, List::cons(45i64, List::cons(37i64, List::cons(-91i64, List::cons(-8i64, List::cons(35i64, List::<i64>::nil())))))))))), List::cons(List::cons(29i64, List::cons(118i64, List::cons(-33i64, List::cons(-1i64, List::cons(-32i64, List::cons(-23i64, List::cons(12i64, List::cons(-21i64, List::cons(6i64, List::cons(-50i64, List::<i64>::nil())))))))))), List::cons(List::cons(0i64, List::cons(38i64, List::cons(127i64, List::cons(-59i64, List::cons(10i64, List::cons(-27i64, List::cons(-4i64, List::cons(-4i64, List::cons(-25i64, List::cons(-46i64, List::<i64>::nil())))))))))), List::cons(List::cons(17i64, List::cons(-29i64, List::cons(-22i64, List::cons(33i64, List::cons(22i64, List::cons(-16i64, List::cons(25i64, List::cons(19i64, List::cons(-12i64, List::cons(1i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-13i64, List::cons(-5i64, List::cons(36i64, List::cons(-19i64, List::cons(24i64, List::cons(20i64, List::cons(14i64, List::cons(-15i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-13i64, List::cons(17i64, List::cons(24i64, List::cons(-16i64, List::cons(-27i64, List::cons(-9i64, List::cons(20i64, List::cons(-28i64, List::cons(-11i64, List::cons(-29i64, List::<i64>::nil())))))))))), List::cons(List::cons(17i64, List::cons(11i64, List::cons(6i64, List::cons(0i64, List::cons(-18i64, List::cons(15i64, List::cons(-2i64, List::cons(8i64, List::cons(-10i64, List::cons(-11i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(23i64, List::cons(19i64, List::cons(38i64, List::cons(-11i64, List::cons(6i64, List::cons(11i64, List::cons(-18i64, List::cons(-5i64, List::cons(-15i64, List::<i64>::nil())))))))))), List::cons(List::cons(15i64, List::cons(-15i64, List::cons(54i64, List::cons(-30i64, List::cons(-10i64, List::cons(32i64, List::cons(-10i64, List::cons(-24i64, List::cons(-30i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-29i64, List::cons(88i64, List::cons(17i64, List::cons(-7i64, List::cons(-52i64, List::cons(-1i64, List::cons(-3i64, List::cons(-4i64, List::cons(-22i64, List::cons(19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-8i64, List::cons(27i64, List::cons(19i64, List::cons(78i64, List::cons(-31i64, List::cons(-25i64, List::cons(37i64, List::cons(-12i64, List::cons(-6i64, List::cons(-2i64, List::<i64>::nil())))))))))), List::cons(List::cons(17i64, List::cons(-24i64, List::cons(5i64, List::cons(-21i64, List::cons(4i64, List::cons(-45i64, List::cons(5i64, List::cons(0i64, List::cons(13i64, List::cons(16i64, List::<i64>::nil())))))))))), List::cons(List::cons(54i64, List::cons(-36i64, List::cons(27i64, List::cons(-54i64, List::cons(5i64, List::cons(18i64, List::cons(11i64, List::cons(67i64, List::cons(-43i64, List::cons(-32i64, List::<i64>::nil())))))))))), List::cons(List::cons(-41i64, List::cons(82i64, List::cons(-58i64, List::cons(1i64, List::cons(-7i64, List::cons(11i64, List::cons(-45i64, List::cons(-10i64, List::cons(-38i64, List::cons(35i64, List::<i64>::nil())))))))))), List::cons(List::cons(46i64, List::cons(47i64, List::cons(-59i64, List::cons(-2i64, List::cons(-66i64, List::cons(3i64, List::cons(5i64, List::cons(24i64, List::cons(-22i64, List::cons(47i64, List::<i64>::nil())))))))))), List::cons(List::cons(0i64, List::cons(-42i64, List::cons(26i64, List::cons(-5i64, List::cons(5i64, List::cons(22i64, List::cons(-3i64, List::cons(-10i64, List::cons(-9i64, List::cons(-12i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(9i64, List::cons(57i64, List::cons(-77i64, List::cons(11i64, List::cons(-17i64, List::cons(20i64, List::cons(36i64, List::cons(31i64, List::cons(-60i64, List::<i64>::nil())))))))))), List::cons(List::cons(-53i64, List::cons(19i64, List::cons(-67i64, List::cons(11i64, List::cons(43i64, List::cons(-8i64, List::cons(-15i64, List::cons(66i64, List::cons(27i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(-33i64, List::cons(2i64, List::cons(-27i64, List::cons(22i64, List::cons(12i64, List::cons(13i64, List::cons(-23i64, List::cons(-33i64, List::cons(0i64, List::cons(2i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            append_list(a48, a49)
        };
        let a53 = {
            let a50 = List::cons(List::cons(-3i64, List::cons(1i64, List::cons(-2i64, List::cons(25i64, List::cons(11i64, List::cons(-19i64, List::cons(20i64, List::cons(3i64, List::cons(3i64, List::cons(-5i64, List::<i64>::nil())))))))))), List::cons(List::cons(15i64, List::cons(37i64, List::cons(-18i64, List::cons(-25i64, List::cons(-23i64, List::cons(-2i64, List::cons(18i64, List::cons(-12i64, List::cons(5i64, List::cons(14i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(57i64, List::cons(-18i64, List::cons(-31i64, List::cons(14i64, List::cons(43i64, List::cons(-7i64, List::cons(-13i64, List::cons(-34i64, List::cons(-4i64, List::<i64>::nil())))))))))), List::cons(List::cons(-25i64, List::cons(-16i64, List::cons(-26i64, List::cons(-34i64, List::cons(-11i64, List::cons(66i64, List::cons(1i64, List::cons(6i64, List::cons(-30i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(4i64, List::cons(15i64, List::cons(33i64, List::cons(21i64, List::cons(-19i64, List::cons(22i64, List::cons(-3i64, List::cons(9i64, List::cons(12i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-5i64, List::cons(49i64, List::cons(21i64, List::cons(-11i64, List::cons(20i64, List::cons(16i64, List::cons(9i64, List::cons(33i64, List::cons(-35i64, List::cons(-34i64, List::<i64>::nil())))))))))), List::cons(List::cons(-40i64, List::cons(-61i64, List::cons(10i64, List::cons(42i64, List::cons(13i64, List::cons(-28i64, List::cons(-35i64, List::cons(-13i64, List::cons(-2i64, List::cons(104i64, List::<i64>::nil())))))))))), List::cons(List::cons(-22i64, List::cons(-20i64, List::cons(-17i64, List::cons(63i64, List::cons(-9i64, List::cons(11i64, List::cons(-14i64, List::cons(3i64, List::cons(36i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-30i64, List::cons(29i64, List::cons(-2i64, List::cons(-26i64, List::cons(11i64, List::cons(-8i64, List::cons(25i64, List::cons(11i64, List::cons(-21i64, List::cons(-19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-2i64, List::cons(24i64, List::cons(50i64, List::cons(-27i64, List::cons(-6i64, List::cons(55i64, List::cons(-45i64, List::cons(-9i64, List::cons(-9i64, List::cons(20i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(-65i64, List::cons(13i64, List::cons(84i64, List::cons(14i64, List::cons(12i64, List::cons(25i64, List::cons(21i64, List::cons(-6i64, List::cons(42i64, List::<i64>::nil())))))))))), List::cons(List::cons(0i64, List::cons(-40i64, List::cons(-27i64, List::cons(-26i64, List::cons(-19i64, List::cons(-20i64, List::cons(29i64, List::cons(15i64, List::cons(12i64, List::cons(-32i64, List::<i64>::nil())))))))))), List::cons(List::cons(-26i64, List::cons(12i64, List::cons(22i64, List::cons(-7i64, List::cons(-2i64, List::cons(15i64, List::cons(11i64, List::cons(-10i64, List::cons(-16i64, List::cons(22i64, List::<i64>::nil())))))))))), List::cons(List::cons(41i64, List::cons(-37i64, List::cons(15i64, List::cons(8i64, List::cons(-15i64, List::cons(-1i64, List::cons(-23i64, List::cons(-39i64, List::cons(4i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(30i64, List::cons(-21i64, List::cons(-3i64, List::cons(30i64, List::cons(-53i64, List::cons(40i64, List::cons(57i64, List::cons(-81i64, List::cons(48i64, List::cons(-51i64, List::<i64>::nil())))))))))), List::cons(List::cons(-26i64, List::cons(40i64, List::cons(-15i64, List::cons(36i64, List::cons(7i64, List::cons(34i64, List::cons(0i64, List::cons(-52i64, List::cons(16i64, List::cons(-11i64, List::<i64>::nil())))))))))), List::cons(List::cons(-28i64, List::cons(-30i64, List::cons(14i64, List::cons(-9i64, List::cons(-6i64, List::cons(-34i64, List::cons(7i64, List::cons(21i64, List::cons(-5i64, List::cons(-11i64, List::<i64>::nil())))))))))), List::cons(List::cons(-23i64, List::cons(20i64, List::cons(24i64, List::cons(43i64, List::cons(-5i64, List::cons(9i64, List::cons(11i64, List::cons(-8i64, List::cons(10i64, List::cons(7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-9i64, List::cons(-34i64, List::cons(32i64, List::cons(29i64, List::cons(-2i64, List::cons(12i64, List::cons(-5i64, List::cons(3i64, List::cons(-8i64, List::cons(7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-6i64, List::cons(-15i64, List::cons(-8i64, List::cons(-32i64, List::cons(8i64, List::cons(-3i64, List::cons(19i64, List::cons(17i64, List::cons(-15i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-15i64, List::cons(52i64, List::cons(-43i64, List::cons(-10i64, List::cons(5i64, List::cons(10i64, List::cons(1i64, List::cons(27i64, List::cons(11i64, List::cons(-35i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(56i64, List::cons(-25i64, List::cons(-82i64, List::cons(25i64, List::cons(19i64, List::cons(-38i64, List::cons(0i64, List::cons(-12i64, List::cons(15i64, List::<i64>::nil())))))))))), List::cons(List::cons(90i64, List::cons(41i64, List::cons(25i64, List::cons(-17i64, List::cons(12i64, List::cons(45i64, List::cons(-78i64, List::cons(0i64, List::cons(-43i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(-4i64, List::cons(15i64, List::cons(-7i64, List::cons(14i64, List::cons(-10i64, List::cons(9i64, List::cons(-2i64, List::cons(-20i64, List::cons(-25i64, List::cons(-46i64, List::<i64>::nil())))))))))), List::cons(List::cons(-2i64, List::cons(-64i64, List::cons(-66i64, List::cons(-80i64, List::cons(55i64, List::cons(-9i64, List::cons(-7i64, List::cons(-44i64, List::cons(32i64, List::cons(73i64, List::<i64>::nil())))))))))), List::cons(List::cons(10i64, List::cons(-2i64, List::cons(-63i64, List::cons(-48i64, List::cons(41i64, List::cons(32i64, List::cons(-30i64, List::cons(-26i64, List::cons(19i64, List::cons(60i64, List::<i64>::nil())))))))))), List::cons(List::cons(-7i64, List::cons(82i64, List::cons(-75i64, List::cons(41i64, List::cons(-2i64, List::cons(-27i64, List::cons(-100i64, List::cons(-22i64, List::cons(19i64, List::cons(64i64, List::<i64>::nil())))))))))), List::cons(List::cons(26i64, List::cons(-35i64, List::cons(6i64, List::cons(-4i64, List::cons(-6i64, List::cons(-33i64, List::cons(19i64, List::cons(13i64, List::cons(16i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(12i64, List::cons(-34i64, List::cons(27i64, List::cons(50i64, List::cons(8i64, List::cons(-6i64, List::cons(18i64, List::cons(-32i64, List::cons(15i64, List::cons(-15i64, List::<i64>::nil())))))))))), List::cons(List::cons(45i64, List::cons(-62i64, List::cons(107i64, List::cons(-30i64, List::cons(11i64, List::cons(6i64, List::cons(48i64, List::cons(-38i64, List::cons(17i64, List::cons(-40i64, List::<i64>::nil())))))))))), List::cons(List::cons(-38i64, List::cons(-3i64, List::cons(75i64, List::cons(-3i64, List::cons(-32i64, List::cons(-51i64, List::cons(31i64, List::cons(12i64, List::cons(-13i64, List::cons(-12i64, List::<i64>::nil())))))))))), List::cons(List::cons(19i64, List::cons(-38i64, List::cons(-15i64, List::cons(37i64, List::cons(-10i64, List::cons(21i64, List::cons(29i64, List::cons(-60i64, List::cons(-4i64, List::cons(-20i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            let a51 = List::cons(List::cons(-23i64, List::cons(-35i64, List::cons(44i64, List::cons(24i64, List::cons(-15i64, List::cons(-32i64, List::cons(-9i64, List::cons(8i64, List::cons(9i64, List::cons(14i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-53i64, List::cons(61i64, List::cons(-22i64, List::cons(-26i64, List::cons(9i64, List::cons(35i64, List::cons(-42i64, List::cons(14i64, List::cons(0i64, List::<i64>::nil())))))))))), List::cons(List::cons(-5i64, List::cons(27i64, List::cons(-21i64, List::cons(-41i64, List::cons(27i64, List::cons(6i64, List::cons(27i64, List::cons(-9i64, List::cons(3i64, List::cons(-38i64, List::<i64>::nil())))))))))), List::cons(List::cons(-23i64, List::cons(67i64, List::cons(-15i64, List::cons(-40i64, List::cons(66i64, List::cons(-41i64, List::cons(30i64, List::cons(-5i64, List::cons(12i64, List::cons(-15i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(33i64, List::cons(9i64, List::cons(37i64, List::cons(3i64, List::cons(-51i64, List::cons(-39i64, List::cons(-25i64, List::cons(-5i64, List::cons(43i64, List::<i64>::nil())))))))))), List::cons(List::cons(30i64, List::cons(-91i64, List::cons(4i64, List::cons(-38i64, List::cons(-84i64, List::cons(23i64, List::cons(-53i64, List::cons(6i64, List::cons(21i64, List::cons(79i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(1i64, List::cons(-8i64, List::cons(-106i64, List::cons(7i64, List::cons(16i64, List::cons(89i64, List::cons(-11i64, List::cons(16i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-37i64, List::cons(54i64, List::cons(-22i64, List::cons(23i64, List::cons(118i64, List::cons(-24i64, List::cons(-46i64, List::cons(21i64, List::cons(0i64, List::cons(-104i64, List::<i64>::nil())))))))))), List::cons(List::cons(11i64, List::cons(6i64, List::cons(55i64, List::cons(-6i64, List::cons(18i64, List::cons(21i64, List::cons(-35i64, List::cons(41i64, List::cons(12i64, List::cons(-54i64, List::<i64>::nil())))))))))), List::cons(List::cons(-24i64, List::cons(-14i64, List::cons(33i64, List::cons(7i64, List::cons(-2i64, List::cons(4i64, List::cons(6i64, List::cons(17i64, List::cons(1i64, List::cons(-71i64, List::<i64>::nil())))))))))), List::cons(List::cons(22i64, List::cons(76i64, List::cons(-47i64, List::cons(58i64, List::cons(34i64, List::cons(-36i64, List::cons(57i64, List::cons(-52i64, List::cons(0i64, List::cons(-21i64, List::<i64>::nil())))))))))), List::cons(List::cons(40i64, List::cons(54i64, List::cons(33i64, List::cons(-24i64, List::cons(-42i64, List::cons(-21i64, List::cons(-57i64, List::cons(-36i64, List::cons(-8i64, List::cons(64i64, List::<i64>::nil())))))))))), List::cons(List::cons(-40i64, List::cons(91i64, List::cons(-20i64, List::cons(9i64, List::cons(10i64, List::cons(80i64, List::cons(-58i64, List::cons(-3i64, List::cons(-32i64, List::cons(-15i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(1i64, List::cons(-21i64, List::cons(-8i64, List::cons(-67i64, List::cons(4i64, List::cons(-31i64, List::cons(55i64, List::cons(-27i64, List::cons(19i64, List::<i64>::nil())))))))))), List::cons(List::cons(17i64, List::cons(28i64, List::cons(1i64, List::cons(28i64, List::cons(-17i64, List::cons(43i64, List::cons(-54i64, List::cons(25i64, List::cons(6i64, List::cons(30i64, List::<i64>::nil())))))))))), List::cons(List::cons(-13i64, List::cons(4i64, List::cons(-40i64, List::cons(66i64, List::cons(-70i64, List::cons(51i64, List::cons(7i64, List::cons(3i64, List::cons(34i64, List::cons(-4i64, List::<i64>::nil())))))))))), List::cons(List::cons(8i64, List::cons(-3i64, List::cons(11i64, List::cons(1i64, List::cons(-30i64, List::cons(17i64, List::cons(5i64, List::cons(-6i64, List::cons(13i64, List::cons(10i64, List::<i64>::nil())))))))))), List::cons(List::cons(19i64, List::cons(-20i64, List::cons(28i64, List::cons(-70i64, List::cons(-23i64, List::cons(48i64, List::cons(22i64, List::cons(-9i64, List::cons(1i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(40i64, List::cons(2i64, List::cons(-13i64, List::cons(1i64, List::cons(30i64, List::cons(9i64, List::cons(-6i64, List::cons(-16i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(4i64, List::cons(-9i64, List::cons(-12i64, List::cons(-14i64, List::cons(-16i64, List::cons(-14i64, List::cons(22i64, List::cons(10i64, List::cons(9i64, List::cons(22i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(-22i64, List::cons(0i64, List::cons(-15i64, List::cons(16i64, List::cons(29i64, List::cons(18i64, List::cons(24i64, List::cons(-21i64, List::cons(34i64, List::<i64>::nil())))))))))), List::cons(List::cons(-42i64, List::cons(4i64, List::cons(18i64, List::cons(107i64, List::cons(-44i64, List::cons(-23i64, List::cons(-22i64, List::cons(9i64, List::cons(-29i64, List::cons(-18i64, List::<i64>::nil())))))))))), List::cons(List::cons(34i64, List::cons(46i64, List::cons(31i64, List::cons(-25i64, List::cons(-50i64, List::cons(-22i64, List::cons(-60i64, List::cons(89i64, List::cons(-50i64, List::cons(-39i64, List::<i64>::nil())))))))))), List::cons(List::cons(26i64, List::cons(56i64, List::cons(30i64, List::cons(-76i64, List::cons(-14i64, List::cons(-15i64, List::cons(35i64, List::cons(29i64, List::cons(-19i64, List::cons(-29i64, List::<i64>::nil())))))))))), List::cons(List::cons(46i64, List::cons(-18i64, List::cons(12i64, List::cons(-98i64, List::cons(11i64, List::cons(-12i64, List::cons(46i64, List::cons(-6i64, List::cons(5i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(-9i64, List::cons(60i64, List::cons(20i64, List::cons(-11i64, List::cons(9i64, List::cons(0i64, List::cons(-17i64, List::cons(15i64, List::cons(26i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(-28i64, List::cons(39i64, List::cons(-1i64, List::cons(-6i64, List::cons(-21i64, List::cons(7i64, List::cons(-1i64, List::cons(71i64, List::cons(-22i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(23i64, List::cons(0i64, List::cons(-46i64, List::cons(-63i64, List::cons(-20i64, List::cons(-27i64, List::cons(21i64, List::cons(-3i64, List::cons(3i64, List::cons(-5i64, List::<i64>::nil())))))))))), List::cons(List::cons(15i64, List::cons(-1i64, List::cons(46i64, List::cons(-20i64, List::cons(7i64, List::cons(-12i64, List::cons(12i64, List::cons(-69i64, List::cons(19i64, List::cons(-8i64, List::<i64>::nil())))))))))), List::cons(List::cons(-75i64, List::cons(29i64, List::cons(-1i64, List::cons(-124i64, List::cons(58i64, List::cons(-29i64, List::cons(12i64, List::cons(58i64, List::cons(-2i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(-19i64, List::cons(-31i64, List::cons(14i64, List::cons(69i64, List::cons(52i64, List::cons(0i64, List::cons(6i64, List::cons(-13i64, List::cons(-25i64, List::cons(14i64, List::<i64>::nil())))))))))), List::cons(List::cons(56i64, List::cons(-26i64, List::cons(-23i64, List::cons(26i64, List::cons(-19i64, List::cons(45i64, List::cons(2i64, List::cons(-28i64, List::cons(-11i64, List::cons(-17i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            append_list(a50, a51)
        };
        append_list(a52, a53)
    };
    let a61 = {
        let a58 = {
            let a54 = List::cons(List::cons(-6i64, List::cons(-44i64, List::cons(30i64, List::cons(0i64, List::cons(-2i64, List::cons(-9i64, List::cons(31i64, List::cons(-35i64, List::cons(-1i64, List::cons(18i64, List::<i64>::nil())))))))))), List::cons(List::cons(-55i64, List::cons(-12i64, List::cons(48i64, List::cons(44i64, List::cons(-49i64, List::cons(-13i64, List::cons(33i64, List::cons(-82i64, List::cons(31i64, List::cons(24i64, List::<i64>::nil())))))))))), List::cons(List::cons(47i64, List::cons(-8i64, List::cons(13i64, List::cons(-37i64, List::cons(-20i64, List::cons(-50i64, List::cons(67i64, List::cons(-60i64, List::cons(-11i64, List::cons(68i64, List::<i64>::nil())))))))))), List::cons(List::cons(28i64, List::cons(52i64, List::cons(-14i64, List::cons(-51i64, List::cons(40i64, List::cons(10i64, List::cons(46i64, List::cons(-17i64, List::cons(-16i64, List::cons(-27i64, List::<i64>::nil())))))))))), List::cons(List::cons(8i64, List::cons(26i64, List::cons(-40i64, List::cons(-31i64, List::cons(34i64, List::cons(-34i64, List::cons(27i64, List::cons(21i64, List::cons(-3i64, List::cons(8i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(13i64, List::cons(-11i64, List::cons(-3i64, List::cons(24i64, List::cons(-19i64, List::cons(-22i64, List::cons(-27i64, List::cons(3i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(27i64, List::cons(26i64, List::cons(-27i64, List::cons(79i64, List::cons(-44i64, List::cons(-26i64, List::cons(16i64, List::cons(11i64, List::cons(-46i64, List::cons(-16i64, List::<i64>::nil())))))))))), List::cons(List::cons(12i64, List::cons(23i64, List::cons(58i64, List::cons(2i64, List::cons(-13i64, List::cons(-9i64, List::cons(-35i64, List::cons(4i64, List::cons(20i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(4i64, List::cons(-24i64, List::cons(-12i64, List::cons(-125i64, List::cons(58i64, List::cons(22i64, List::cons(36i64, List::cons(-5i64, List::cons(14i64, List::cons(-40i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(-28i64, List::cons(18i64, List::cons(-103i64, List::cons(-8i64, List::cons(-46i64, List::cons(-20i64, List::cons(-31i64, List::cons(127i64, List::cons(-35i64, List::<i64>::nil())))))))))), List::cons(List::cons(-23i64, List::cons(-19i64, List::cons(67i64, List::cons(37i64, List::cons(19i64, List::cons(23i64, List::cons(-61i64, List::cons(33i64, List::cons(-20i64, List::cons(11i64, List::<i64>::nil())))))))))), List::cons(List::cons(34i64, List::cons(-18i64, List::cons(-32i64, List::cons(-18i64, List::cons(-14i64, List::cons(-1i64, List::cons(-36i64, List::cons(15i64, List::cons(0i64, List::cons(6i64, List::<i64>::nil())))))))))), List::cons(List::cons(6i64, List::cons(-27i64, List::cons(17i64, List::cons(5i64, List::cons(-18i64, List::cons(11i64, List::cons(-10i64, List::cons(-1i64, List::cons(-11i64, List::cons(9i64, List::<i64>::nil())))))))))), List::cons(List::cons(-14i64, List::cons(-16i64, List::cons(-54i64, List::cons(46i64, List::cons(-6i64, List::cons(36i64, List::cons(22i64, List::cons(18i64, List::cons(-25i64, List::cons(18i64, List::<i64>::nil())))))))))), List::cons(List::cons(-53i64, List::cons(37i64, List::cons(-13i64, List::cons(111i64, List::cons(19i64, List::cons(34i64, List::cons(-30i64, List::cons(36i64, List::cons(-32i64, List::cons(64i64, List::<i64>::nil())))))))))), List::cons(List::cons(-2i64, List::cons(16i64, List::cons(-44i64, List::cons(44i64, List::cons(-8i64, List::cons(23i64, List::cons(-11i64, List::cons(12i64, List::cons(-7i64, List::cons(9i64, List::<i64>::nil())))))))))), List::cons(List::cons(-6i64, List::cons(-10i64, List::cons(-18i64, List::cons(-1i64, List::cons(2i64, List::cons(-4i64, List::cons(43i64, List::cons(-19i64, List::cons(-1i64, List::cons(-40i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(46i64, List::cons(-17i64, List::cons(-19i64, List::cons(-9i64, List::cons(32i64, List::cons(46i64, List::cons(-27i64, List::cons(-1i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(24i64, List::cons(20i64, List::cons(-33i64, List::cons(20i64, List::cons(7i64, List::cons(37i64, List::cons(-30i64, List::cons(9i64, List::cons(-42i64, List::<i64>::nil())))))))))), List::cons(List::cons(-10i64, List::cons(11i64, List::cons(-5i64, List::cons(8i64, List::cons(-9i64, List::cons(7i64, List::cons(33i64, List::cons(-15i64, List::cons(10i64, List::cons(-14i64, List::<i64>::nil())))))))))), List::cons(List::cons(21i64, List::cons(-24i64, List::cons(-48i64, List::cons(-15i64, List::cons(-18i64, List::cons(60i64, List::cons(19i64, List::cons(-7i64, List::cons(20i64, List::cons(-15i64, List::<i64>::nil())))))))))), List::cons(List::cons(-9i64, List::cons(20i64, List::cons(-12i64, List::cons(-23i64, List::cons(35i64, List::cons(40i64, List::cons(15i64, List::cons(-41i64, List::cons(2i64, List::cons(24i64, List::<i64>::nil())))))))))), List::cons(List::cons(43i64, List::cons(-20i64, List::cons(25i64, List::cons(-10i64, List::cons(22i64, List::cons(-24i64, List::cons(-34i64, List::cons(56i64, List::cons(-40i64, List::cons(-60i64, List::<i64>::nil())))))))))), List::cons(List::cons(28i64, List::cons(-43i64, List::cons(-35i64, List::cons(45i64, List::cons(-21i64, List::cons(-9i64, List::cons(21i64, List::cons(-2i64, List::cons(7i64, List::cons(-39i64, List::<i64>::nil())))))))))), List::cons(List::cons(1i64, List::cons(-76i64, List::cons(-51i64, List::cons(-27i64, List::cons(-3i64, List::cons(-8i64, List::cons(70i64, List::cons(-30i64, List::cons(28i64, List::cons(30i64, List::<i64>::nil())))))))))), List::cons(List::cons(6i64, List::cons(-9i64, List::cons(-38i64, List::cons(13i64, List::cons(-26i64, List::cons(2i64, List::cons(15i64, List::cons(-30i64, List::cons(6i64, List::cons(-27i64, List::<i64>::nil())))))))))), List::cons(List::cons(15i64, List::cons(89i64, List::cons(-49i64, List::cons(-54i64, List::cons(24i64, List::cons(24i64, List::cons(-73i64, List::cons(9i64, List::cons(-16i64, List::cons(38i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-36i64, List::cons(-15i64, List::cons(10i64, List::cons(20i64, List::cons(-4i64, List::cons(-16i64, List::cons(-25i64, List::cons(-11i64, List::cons(31i64, List::<i64>::nil())))))))))), List::cons(List::cons(13i64, List::cons(-55i64, List::cons(45i64, List::cons(-7i64, List::cons(22i64, List::cons(-11i64, List::cons(13i64, List::cons(-30i64, List::cons(19i64, List::cons(-51i64, List::<i64>::nil())))))))))), List::cons(List::cons(18i64, List::cons(2i64, List::cons(14i64, List::cons(-61i64, List::cons(-23i64, List::cons(-95i64, List::cons(39i64, List::cons(21i64, List::cons(29i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-127i64, List::cons(11i64, List::cons(28i64, List::cons(-56i64, List::cons(127i64, List::cons(-74i64, List::cons(-66i64, List::cons(99i64, List::cons(-27i64, List::cons(119i64, List::<i64>::nil())))))))))), List::cons(List::cons(-43i64, List::cons(-18i64, List::cons(21i64, List::cons(-13i64, List::cons(38i64, List::cons(5i64, List::cons(-16i64, List::cons(-20i64, List::cons(4i64, List::cons(32i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            let a55 = List::cons(List::cons(-12i64, List::cons(-11i64, List::cons(-11i64, List::cons(-11i64, List::cons(-29i64, List::cons(-35i64, List::cons(-15i64, List::cons(27i64, List::cons(4i64, List::cons(14i64, List::<i64>::nil())))))))))), List::cons(List::cons(8i64, List::cons(-6i64, List::cons(-12i64, List::cons(24i64, List::cons(1i64, List::cons(-32i64, List::cons(28i64, List::cons(-14i64, List::cons(6i64, List::cons(38i64, List::<i64>::nil())))))))))), List::cons(List::cons(-52i64, List::cons(24i64, List::cons(9i64, List::cons(89i64, List::cons(2i64, List::cons(-34i64, List::cons(17i64, List::cons(5i64, List::cons(-24i64, List::cons(-18i64, List::<i64>::nil())))))))))), List::cons(List::cons(-49i64, List::cons(1i64, List::cons(-3i64, List::cons(6i64, List::cons(-5i64, List::cons(33i64, List::cons(0i64, List::cons(-29i64, List::cons(5i64, List::cons(-21i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(-23i64, List::cons(11i64, List::cons(-11i64, List::cons(-22i64, List::cons(-24i64, List::cons(4i64, List::cons(4i64, List::cons(8i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(38i64, List::cons(41i64, List::cons(-20i64, List::cons(13i64, List::cons(-21i64, List::cons(-43i64, List::cons(-13i64, List::cons(0i64, List::cons(-2i64, List::cons(-33i64, List::<i64>::nil())))))))))), List::cons(List::cons(-32i64, List::cons(30i64, List::cons(35i64, List::cons(-5i64, List::cons(-3i64, List::cons(25i64, List::cons(17i64, List::cons(77i64, List::cons(-18i64, List::cons(-38i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(-47i64, List::cons(-16i64, List::cons(44i64, List::cons(43i64, List::cons(40i64, List::cons(25i64, List::cons(1i64, List::cons(13i64, List::cons(-21i64, List::<i64>::nil())))))))))), List::cons(List::cons(3i64, List::cons(-28i64, List::cons(14i64, List::cons(-49i64, List::cons(14i64, List::cons(-8i64, List::cons(-7i64, List::cons(-1i64, List::cons(-12i64, List::cons(-19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-27i64, List::cons(49i64, List::cons(-19i64, List::cons(-38i64, List::cons(-3i64, List::cons(-3i64, List::cons(2i64, List::cons(4i64, List::cons(16i64, List::cons(28i64, List::<i64>::nil())))))))))), List::cons(List::cons(-36i64, List::cons(3i64, List::cons(-32i64, List::cons(-33i64, List::cons(28i64, List::cons(14i64, List::cons(-21i64, List::cons(-17i64, List::cons(4i64, List::cons(52i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(-22i64, List::cons(74i64, List::cons(-42i64, List::cons(39i64, List::cons(-24i64, List::cons(5i64, List::cons(44i64, List::cons(-21i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(-5i64, List::cons(-23i64, List::cons(-6i64, List::cons(7i64, List::cons(-10i64, List::cons(-15i64, List::cons(23i64, List::cons(14i64, List::cons(9i64, List::cons(5i64, List::<i64>::nil())))))))))), List::cons(List::cons(2i64, List::cons(7i64, List::cons(-76i64, List::cons(40i64, List::cons(4i64, List::cons(-15i64, List::cons(3i64, List::cons(-8i64, List::cons(8i64, List::cons(23i64, List::<i64>::nil())))))))))), List::cons(List::cons(40i64, List::cons(-4i64, List::cons(11i64, List::cons(-15i64, List::cons(8i64, List::cons(7i64, List::cons(-21i64, List::cons(-15i64, List::cons(-7i64, List::cons(28i64, List::<i64>::nil())))))))))), List::cons(List::cons(-19i64, List::cons(13i64, List::cons(76i64, List::cons(-31i64, List::cons(25i64, List::cons(27i64, List::cons(-13i64, List::cons(-51i64, List::cons(-6i64, List::cons(39i64, List::<i64>::nil())))))))))), List::cons(List::cons(-38i64, List::cons(-24i64, List::cons(-8i64, List::cons(30i64, List::cons(-41i64, List::cons(29i64, List::cons(-14i64, List::cons(30i64, List::cons(25i64, List::cons(-30i64, List::<i64>::nil())))))))))), List::cons(List::cons(10i64, List::cons(40i64, List::cons(-10i64, List::cons(8i64, List::cons(-14i64, List::cons(-2i64, List::cons(-18i64, List::cons(-17i64, List::cons(8i64, List::cons(27i64, List::<i64>::nil())))))))))), List::cons(List::cons(28i64, List::cons(16i64, List::cons(-44i64, List::cons(15i64, List::cons(32i64, List::cons(32i64, List::cons(-57i64, List::cons(-36i64, List::cons(2i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-11i64, List::cons(-7i64, List::cons(-12i64, List::cons(39i64, List::cons(51i64, List::cons(6i64, List::cons(40i64, List::cons(2i64, List::cons(-17i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-11i64, List::cons(4i64, List::cons(-87i64, List::cons(57i64, List::cons(-14i64, List::cons(17i64, List::cons(26i64, List::cons(-25i64, List::cons(31i64, List::<i64>::nil())))))))))), List::cons(List::cons(9i64, List::cons(-6i64, List::cons(-16i64, List::cons(-24i64, List::cons(-14i64, List::cons(31i64, List::cons(33i64, List::cons(-28i64, List::cons(-30i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-19i64, List::cons(58i64, List::cons(-5i64, List::cons(-20i64, List::cons(-23i64, List::cons(13i64, List::cons(45i64, List::cons(29i64, List::cons(-27i64, List::cons(-9i64, List::<i64>::nil())))))))))), List::cons(List::cons(12i64, List::cons(-13i64, List::cons(-15i64, List::cons(-49i64, List::cons(-25i64, List::cons(0i64, List::cons(46i64, List::cons(21i64, List::cons(35i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(7i64, List::cons(-34i64, List::cons(77i64, List::cons(-54i64, List::cons(-13i64, List::cons(-28i64, List::cons(13i64, List::cons(-55i64, List::cons(-7i64, List::cons(1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-3i64, List::cons(52i64, List::cons(76i64, List::cons(-61i64, List::cons(-25i64, List::cons(-14i64, List::cons(41i64, List::cons(-9i64, List::cons(54i64, List::cons(-87i64, List::<i64>::nil())))))))))), List::cons(List::cons(2i64, List::cons(-2i64, List::cons(63i64, List::cons(-34i64, List::cons(4i64, List::cons(-47i64, List::cons(23i64, List::cons(2i64, List::cons(-24i64, List::cons(64i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-11i64, List::cons(-46i64, List::cons(33i64, List::cons(-21i64, List::cons(19i64, List::cons(-15i64, List::cons(-14i64, List::cons(1i64, List::cons(-24i64, List::<i64>::nil())))))))))), List::cons(List::cons(-20i64, List::cons(19i64, List::cons(-20i64, List::cons(85i64, List::cons(1i64, List::cons(-9i64, List::cons(-38i64, List::cons(26i64, List::cons(14i64, List::cons(19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-5i64, List::cons(-23i64, List::cons(35i64, List::cons(-6i64, List::cons(-37i64, List::cons(18i64, List::cons(-38i64, List::cons(21i64, List::cons(-15i64, List::cons(7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(14i64, List::cons(5i64, List::cons(19i64, List::cons(-32i64, List::cons(18i64, List::cons(-5i64, List::cons(-25i64, List::cons(-3i64, List::cons(40i64, List::<i64>::nil())))))))))), List::cons(List::cons(-2i64, List::cons(-22i64, List::cons(-15i64, List::cons(3i64, List::cons(46i64, List::cons(-20i64, List::cons(-17i64, List::cons(7i64, List::cons(-5i64, List::cons(-36i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            append_list(a54, a55)
        };
        let a59 = {
            let a56 = List::cons(List::cons(20i64, List::cons(12i64, List::cons(-24i64, List::cons(-6i64, List::cons(15i64, List::cons(-19i64, List::cons(-4i64, List::cons(9i64, List::cons(-1i64, List::cons(18i64, List::<i64>::nil())))))))))), List::cons(List::cons(14i64, List::cons(-33i64, List::cons(12i64, List::cons(18i64, List::cons(-15i64, List::cons(17i64, List::cons(-48i64, List::cons(-2i64, List::cons(17i64, List::cons(8i64, List::<i64>::nil())))))))))), List::cons(List::cons(0i64, List::cons(-15i64, List::cons(-31i64, List::cons(1i64, List::cons(-34i64, List::cons(11i64, List::cons(28i64, List::cons(-27i64, List::cons(-11i64, List::cons(11i64, List::<i64>::nil())))))))))), List::cons(List::cons(-14i64, List::cons(14i64, List::cons(-43i64, List::cons(-40i64, List::cons(-25i64, List::cons(41i64, List::cons(51i64, List::cons(24i64, List::cons(3i64, List::cons(-32i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(25i64, List::cons(32i64, List::cons(26i64, List::cons(1i64, List::cons(-8i64, List::cons(-22i64, List::cons(1i64, List::cons(-13i64, List::cons(-9i64, List::<i64>::nil())))))))))), List::cons(List::cons(-10i64, List::cons(7i64, List::cons(45i64, List::cons(-1i64, List::cons(-16i64, List::cons(-6i64, List::cons(18i64, List::cons(12i64, List::cons(-2i64, List::cons(-35i64, List::<i64>::nil())))))))))), List::cons(List::cons(27i64, List::cons(111i64, List::cons(21i64, List::cons(-25i64, List::cons(-37i64, List::cons(-3i64, List::cons(16i64, List::cons(-26i64, List::cons(-22i64, List::cons(-16i64, List::<i64>::nil())))))))))), List::cons(List::cons(-54i64, List::cons(35i64, List::cons(-23i64, List::cons(24i64, List::cons(0i64, List::cons(33i64, List::cons(50i64, List::cons(27i64, List::cons(-20i64, List::cons(-14i64, List::<i64>::nil())))))))))), List::cons(List::cons(-43i64, List::cons(22i64, List::cons(-15i64, List::cons(4i64, List::cons(-11i64, List::cons(26i64, List::cons(-44i64, List::cons(41i64, List::cons(22i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(44i64, List::cons(39i64, List::cons(22i64, List::cons(-69i64, List::cons(-4i64, List::cons(-46i64, List::cons(-40i64, List::cons(50i64, List::cons(-17i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(12i64, List::cons(71i64, List::cons(12i64, List::cons(0i64, List::cons(-18i64, List::cons(31i64, List::cons(0i64, List::cons(46i64, List::cons(-11i64, List::cons(-45i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(-78i64, List::cons(-50i64, List::cons(77i64, List::cons(-11i64, List::cons(-59i64, List::cons(-39i64, List::cons(-9i64, List::cons(51i64, List::cons(53i64, List::<i64>::nil())))))))))), List::cons(List::cons(1i64, List::cons(-85i64, List::cons(-17i64, List::cons(32i64, List::cons(5i64, List::cons(16i64, List::cons(16i64, List::cons(-4i64, List::cons(-10i64, List::cons(44i64, List::<i64>::nil())))))))))), List::cons(List::cons(33i64, List::cons(-2i64, List::cons(81i64, List::cons(-40i64, List::cons(18i64, List::cons(-17i64, List::cons(29i64, List::cons(-40i64, List::cons(-23i64, List::cons(-33i64, List::<i64>::nil())))))))))), List::cons(List::cons(21i64, List::cons(15i64, List::cons(24i64, List::cons(-48i64, List::cons(-8i64, List::cons(-4i64, List::cons(0i64, List::cons(24i64, List::cons(-27i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(59i64, List::cons(-76i64, List::cons(3i64, List::cons(67i64, List::cons(10i64, List::cons(9i64, List::cons(38i64, List::cons(-21i64, List::cons(-8i64, List::cons(-13i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(-16i64, List::cons(-6i64, List::cons(14i64, List::cons(19i64, List::cons(-26i64, List::cons(29i64, List::cons(6i64, List::cons(12i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(0i64, List::cons(67i64, List::cons(-28i64, List::cons(-62i64, List::cons(59i64, List::cons(29i64, List::cons(32i64, List::cons(25i64, List::cons(-19i64, List::cons(-41i64, List::<i64>::nil())))))))))), List::cons(List::cons(-11i64, List::cons(32i64, List::cons(-5i64, List::cons(-82i64, List::cons(60i64, List::cons(16i64, List::cons(-13i64, List::cons(-12i64, List::cons(1i64, List::cons(-72i64, List::<i64>::nil())))))))))), List::cons(List::cons(-16i64, List::cons(86i64, List::cons(-51i64, List::cons(-25i64, List::cons(39i64, List::cons(15i64, List::cons(16i64, List::cons(-14i64, List::cons(-7i64, List::cons(-54i64, List::<i64>::nil())))))))))), List::cons(List::cons(36i64, List::cons(-29i64, List::cons(-39i64, List::cons(-39i64, List::cons(10i64, List::cons(-8i64, List::cons(38i64, List::cons(-35i64, List::cons(22i64, List::cons(14i64, List::<i64>::nil())))))))))), List::cons(List::cons(38i64, List::cons(-127i64, List::cons(-8i64, List::cons(-51i64, List::cons(55i64, List::cons(27i64, List::cons(51i64, List::cons(-46i64, List::cons(5i64, List::cons(-3i64, List::<i64>::nil())))))))))), List::cons(List::cons(-23i64, List::cons(3i64, List::cons(2i64, List::cons(117i64, List::cons(-70i64, List::cons(-48i64, List::cons(10i64, List::cons(45i64, List::cons(9i64, List::cons(-41i64, List::<i64>::nil())))))))))), List::cons(List::cons(20i64, List::cons(20i64, List::cons(81i64, List::cons(39i64, List::cons(-10i64, List::cons(-127i64, List::cons(-46i64, List::cons(-24i64, List::cons(30i64, List::cons(23i64, List::<i64>::nil())))))))))), List::cons(List::cons(47i64, List::cons(-31i64, List::cons(-60i64, List::cons(2i64, List::cons(-8i64, List::cons(-21i64, List::cons(40i64, List::cons(-12i64, List::cons(27i64, List::cons(20i64, List::<i64>::nil())))))))))), List::cons(List::cons(49i64, List::cons(-69i64, List::cons(19i64, List::cons(-112i64, List::cons(59i64, List::cons(-36i64, List::cons(-31i64, List::cons(-8i64, List::cons(17i64, List::cons(61i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(-10i64, List::cons(32i64, List::cons(-29i64, List::cons(-9i64, List::cons(-2i64, List::cons(-35i64, List::cons(-35i64, List::cons(-19i64, List::cons(6i64, List::<i64>::nil())))))))))), List::cons(List::cons(-10i64, List::cons(-1i64, List::cons(-31i64, List::cons(26i64, List::cons(-15i64, List::cons(18i64, List::cons(24i64, List::cons(38i64, List::cons(3i64, List::cons(-9i64, List::<i64>::nil())))))))))), List::cons(List::cons(27i64, List::cons(-32i64, List::cons(27i64, List::cons(-33i64, List::cons(-27i64, List::cons(8i64, List::cons(-16i64, List::cons(16i64, List::cons(-3i64, List::cons(-7i64, List::<i64>::nil())))))))))), List::cons(List::cons(-30i64, List::cons(62i64, List::cons(-80i64, List::cons(-64i64, List::cons(43i64, List::cons(-16i64, List::cons(-37i64, List::cons(75i64, List::cons(-11i64, List::cons(66i64, List::<i64>::nil())))))))))), List::cons(List::cons(-94i64, List::cons(13i64, List::cons(-25i64, List::cons(29i64, List::cons(78i64, List::cons(9i64, List::cons(-33i64, List::cons(93i64, List::cons(-37i64, List::cons(84i64, List::<i64>::nil())))))))))), List::cons(List::cons(-45i64, List::cons(-17i64, List::cons(-63i64, List::cons(67i64, List::cons(27i64, List::cons(18i64, List::cons(-2i64, List::cons(10i64, List::cons(24i64, List::cons(6i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            let a57 = List::cons(List::cons(-9i64, List::cons(-1i64, List::cons(-22i64, List::cons(-22i64, List::cons(5i64, List::cons(-6i64, List::cons(-15i64, List::cons(-6i64, List::cons(-11i64, List::cons(-16i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(71i64, List::cons(-44i64, List::cons(11i64, List::cons(17i64, List::cons(1i64, List::cons(-28i64, List::cons(17i64, List::cons(-6i64, List::cons(-35i64, List::<i64>::nil())))))))))), List::cons(List::cons(20i64, List::cons(57i64, List::cons(-22i64, List::cons(2i64, List::cons(60i64, List::cons(-54i64, List::cons(26i64, List::cons(5i64, List::cons(10i64, List::cons(-77i64, List::<i64>::nil())))))))))), List::cons(List::cons(-37i64, List::cons(-1i64, List::cons(24i64, List::cons(47i64, List::cons(34i64, List::cons(-26i64, List::cons(27i64, List::cons(-1i64, List::cons(-11i64, List::cons(13i64, List::<i64>::nil())))))))))), List::cons(List::cons(-24i64, List::cons(14i64, List::cons(11i64, List::cons(-4i64, List::cons(16i64, List::cons(-10i64, List::cons(3i64, List::cons(23i64, List::cons(-13i64, List::cons(-5i64, List::<i64>::nil())))))))))), List::cons(List::cons(12i64, List::cons(11i64, List::cons(-15i64, List::cons(-42i64, List::cons(7i64, List::cons(23i64, List::cons(-4i64, List::cons(7i64, List::cons(-29i64, List::cons(-28i64, List::<i64>::nil())))))))))), List::cons(List::cons(23i64, List::cons(43i64, List::cons(-4i64, List::cons(-3i64, List::cons(25i64, List::cons(-21i64, List::cons(-46i64, List::cons(29i64, List::cons(-33i64, List::cons(-22i64, List::<i64>::nil())))))))))), List::cons(List::cons(8i64, List::cons(-35i64, List::cons(-3i64, List::cons(11i64, List::cons(23i64, List::cons(-20i64, List::cons(-26i64, List::cons(-29i64, List::cons(-8i64, List::cons(42i64, List::<i64>::nil())))))))))), List::cons(List::cons(-1i64, List::cons(-39i64, List::cons(2i64, List::cons(-12i64, List::cons(-18i64, List::cons(-5i64, List::cons(12i64, List::cons(22i64, List::cons(-12i64, List::cons(-6i64, List::<i64>::nil())))))))))), List::cons(List::cons(-24i64, List::cons(-3i64, List::cons(-19i64, List::cons(81i64, List::cons(-34i64, List::cons(26i64, List::cons(-19i64, List::cons(35i64, List::cons(-15i64, List::cons(-3i64, List::<i64>::nil())))))))))), List::cons(List::cons(9i64, List::cons(25i64, List::cons(-10i64, List::cons(-62i64, List::cons(-32i64, List::cons(48i64, List::cons(-8i64, List::cons(22i64, List::cons(-4i64, List::cons(17i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(-79i64, List::cons(-67i64, List::cons(116i64, List::cons(-73i64, List::cons(88i64, List::cons(40i64, List::cons(-57i64, List::cons(43i64, List::cons(-26i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(-12i64, List::cons(-14i64, List::cons(-16i64, List::cons(26i64, List::cons(34i64, List::cons(-29i64, List::cons(-16i64, List::cons(-13i64, List::cons(3i64, List::<i64>::nil())))))))))), List::cons(List::cons(28i64, List::cons(-15i64, List::cons(10i64, List::cons(-9i64, List::cons(23i64, List::cons(-30i64, List::cons(-32i64, List::cons(10i64, List::cons(29i64, List::cons(-5i64, List::<i64>::nil())))))))))), List::cons(List::cons(-22i64, List::cons(38i64, List::cons(-25i64, List::cons(28i64, List::cons(-28i64, List::cons(15i64, List::cons(-49i64, List::cons(21i64, List::cons(-10i64, List::cons(23i64, List::<i64>::nil())))))))))), List::cons(List::cons(-34i64, List::cons(1i64, List::cons(31i64, List::cons(6i64, List::cons(-2i64, List::cons(4i64, List::cons(-17i64, List::cons(-31i64, List::cons(50i64, List::cons(-27i64, List::<i64>::nil())))))))))), List::cons(List::cons(17i64, List::cons(-4i64, List::cons(-12i64, List::cons(-9i64, List::cons(1i64, List::cons(-10i64, List::cons(-20i64, List::cons(-21i64, List::cons(6i64, List::cons(-24i64, List::<i64>::nil())))))))))), List::cons(List::cons(-18i64, List::cons(9i64, List::cons(19i64, List::cons(-26i64, List::cons(29i64, List::cons(-33i64, List::cons(45i64, List::cons(29i64, List::cons(-2i64, List::cons(-32i64, List::<i64>::nil())))))))))), List::cons(List::cons(-25i64, List::cons(32i64, List::cons(-39i64, List::cons(24i64, List::cons(9i64, List::cons(-47i64, List::cons(68i64, List::cons(-1i64, List::cons(-13i64, List::cons(-23i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(11i64, List::cons(-28i64, List::cons(12i64, List::cons(11i64, List::cons(4i64, List::cons(0i64, List::cons(-5i64, List::cons(-6i64, List::cons(11i64, List::<i64>::nil())))))))))), List::cons(List::cons(6i64, List::cons(-16i64, List::cons(-2i64, List::cons(-22i64, List::cons(-10i64, List::cons(-13i64, List::cons(-11i64, List::cons(-19i64, List::cons(15i64, List::cons(18i64, List::<i64>::nil())))))))))), List::cons(List::cons(-29i64, List::cons(-42i64, List::cons(-51i64, List::cons(-14i64, List::cons(44i64, List::cons(-35i64, List::cons(69i64, List::cons(4i64, List::cons(6i64, List::cons(36i64, List::<i64>::nil())))))))))), List::cons(List::cons(44i64, List::cons(15i64, List::cons(1i64, List::cons(-111i64, List::cons(-6i64, List::cons(24i64, List::cons(48i64, List::cons(5i64, List::cons(-40i64, List::cons(2i64, List::<i64>::nil())))))))))), List::cons(List::cons(-49i64, List::cons(58i64, List::cons(-32i64, List::cons(14i64, List::cons(72i64, List::cons(-70i64, List::cons(-20i64, List::cons(46i64, List::cons(8i64, List::cons(-18i64, List::<i64>::nil())))))))))), List::cons(List::cons(10i64, List::cons(-6i64, List::cons(-5i64, List::cons(-21i64, List::cons(-7i64, List::cons(12i64, List::cons(3i64, List::cons(22i64, List::cons(-14i64, List::cons(17i64, List::<i64>::nil())))))))))), List::cons(List::cons(67i64, List::cons(-48i64, List::cons(-55i64, List::cons(-56i64, List::cons(-4i64, List::cons(-35i64, List::cons(7i64, List::cons(88i64, List::cons(-3i64, List::cons(6i64, List::<i64>::nil())))))))))), List::cons(List::cons(-11i64, List::cons(81i64, List::cons(14i64, List::cons(-47i64, List::cons(-54i64, List::cons(38i64, List::cons(7i64, List::cons(-6i64, List::cons(27i64, List::cons(-44i64, List::<i64>::nil())))))))))), List::cons(List::cons(51i64, List::cons(-29i64, List::cons(57i64, List::cons(-87i64, List::cons(-4i64, List::cons(28i64, List::cons(-61i64, List::cons(68i64, List::cons(-1i64, List::cons(-43i64, List::<i64>::nil())))))))))), List::cons(List::cons(-5i64, List::cons(-27i64, List::cons(-23i64, List::cons(13i64, List::cons(-14i64, List::cons(17i64, List::cons(2i64, List::cons(1i64, List::cons(1i64, List::cons(-1i64, List::<i64>::nil())))))))))), List::cons(List::cons(-30i64, List::cons(99i64, List::cons(-26i64, List::cons(-46i64, List::cons(11i64, List::cons(30i64, List::cons(-11i64, List::cons(0i64, List::cons(-20i64, List::cons(-19i64, List::<i64>::nil())))))))))), List::cons(List::cons(-17i64, List::cons(22i64, List::cons(-33i64, List::cons(1i64, List::cons(60i64, List::cons(21i64, List::cons(-80i64, List::cons(10i64, List::cons(-40i64, List::cons(87i64, List::<i64>::nil())))))))))), List::cons(List::cons(22i64, List::cons(-26i64, List::cons(-23i64, List::cons(45i64, List::cons(-45i64, List::cons(50i64, List::cons(-38i64, List::cons(40i64, List::cons(-4i64, List::cons(20i64, List::<i64>::nil())))))))))), List::<List<i64>>::nil()))))))))))))))))))))))))))))))));
            append_list(a56, a57)
        };
        append_list(a58, a59)
    };
    append_list(a60, a61)
}

pub fn f17() -> List<i64> {
    List::cons(4170290i64, List::cons(3228102i64, List::cons(4296960i64, List::cons(3259225i64, List::cons(4310572i64, List::cons(3806946i64, List::cons(4095939i64, List::cons(4162557i64, List::cons(6617038i64, List::cons(4237083i64, List::<i64>::nil()))))))))))
}

pub fn f18() -> List<i64> {
    List::cons(78i64, List::cons(128i64, List::cons(186i64, List::cons(150i64, List::cons(0i64, List::cons(255i64, List::cons(68i64, List::cons(74i64, List::cons(202i64, List::cons(69i64, List::<i64>::nil()))))))))))
}

pub fn f19(v0: List<i64>, v1: List<i64>, v2: i64, v3: i64) -> R<i64> {
    let v4: i64 = f35(v2, f36(), 0i64, f37(v0, v1)?)?;
    let v5: i64 = {
        let a77 = {
            let a69 = {
                let a64 = {
                    let a62 = v4;
                    let a63 = f36();
                    int_sub(a62, a63)?
                };
                let a65 = f38();
                int_mul(a64, a65)?
            };
            let a70 = {
                let a68 = {
                    let a66 = v3;
                    let a67 = f39();
                    int_mul(a66, a67)?
                };
                int_neg(a68)?
            };
            int_sub(a69, a70)?
        };
        let a78 = {
            let a76 = {
                let a74 = 2147483648i64;
                let a75 = {
                    let a73 = {
                        let a71 = f40();
                        let a72 = 4294967296i64;
                        int_mul(a71, a72)?
                    };
                    int_neg(a73)?
                };
                int_sub(a74, a75)?
            };
            int_neg(a76)?
        };
        int_sub(a77, a78)?
    };
    let v6: i64 = {
        let a79 = v5;
        let a80 = 4294967296i64;
        let a81 = 0i64;
        int_quot(a79, a80, a81)?
    };
    let v7: i64 = {
        let m84 = {
            let a82 = v6;
            let a83 = 0i64;
            compare(a82, a83)
        };
        if match m84 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            0i64
        } else {
            v6
        }
    };
    let v8: i64 = {
        let m87 = {
            let a85 = 255i64;
            let a86 = v7;
            compare(a85, a86)
        };
        if match m87 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            255i64
        } else {
            v7
        }
    };
    Ok(v8)
}

pub fn f20(v0: List<List<i64>>, v1: u64) -> List<i64> {
    let m90 = {
        let a88 = v0;
        let a89 = v1;
        index_list(a88, a89)
    };
    match m90 {
        None => {
            List::<i64>::nil()
        }
        Some(v2) => {
            v2
        }
    }
}

pub fn f21(v0: List<i64>, v1: u64) -> i64 {
    let m93 = {
        let a91 = v0;
        let a92 = v1;
        index_list(a91, a92)
    };
    match m93 {
        None => {
            0i64
        }
        Some(v2) => {
            v2
        }
    }
}

pub fn f22(v0: List<i64>, v1: u64) -> R<i64> {
    let a94 = f21(v0, v1);
    let a95 = f41();
    int_sub(a94, a95)
}

pub fn f23(v0: Fn2, p99: List<List<i64>>, p100: List<List<i64>>) -> R<List<List<i64>>> {
    let m98 = (p99, p100);
    {
        let mut m98 = m98;
        loop {
            let step = {
                let (v1, v2) = m98;
                let m96 = v2;
                match m96.uncons() {
                    None => {
                        Err::<(List<List<i64>>, List<List<i64>>), R<List<List<i64>>>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<List<i64>>, List<List<i64>>), R<List<List<i64>>>>(({
                            let c97: Fn2 = v0.clone();
                            c97.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m98 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f24(v0: List<List<i64>>, v1: List<i64>) -> List<List<i64>> {
    List::cons(v1, v0)
}

pub fn f25(v0: Bytes, v1: u64) -> R<List<i64>> {
    f34(f42(Fn4::F43(v0, v1), List::<i64>::nil(), f11())?)
}

pub fn f26(v0: List<List<List<i64>>>) -> List<i64> {
    f44(Fn5::F45, List::<i64>::nil(), v0)
}

pub fn f27(v0: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    f46(f47(Fn6::F48, List::<List<List<i64>>>::nil(), v0)?)
}

pub fn f28(v0: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    let v1: List<List<List<List<i64>>>> = f49();
    let v2: List<i64> = f50();
    let v3: List<i64> = f51();
    let m101 = v0;
    match m101.uncons() {
        None => {
            Ok(List::<List<List<i64>>>::nil())
        }
        Some((v4, v5)) => {
            let m102 = v5;
            match m102.uncons() {
                None => {
                    Ok(List::<List<List<i64>>>::nil())
                }
                Some((v6, v7)) => {
                    let m103 = v7;
                    match m103.uncons() {
                        None => {
                            Ok(List::<List<List<i64>>>::nil())
                        }
                        Some((v8, v9)) => {
                            let m104 = v9;
                            match m104.uncons() {
                                None => {
                                    Ok(List::<List<List<i64>>>::nil())
                                }
                                Some((v10, v11)) => {
                                    let m105 = v11;
                                    match m105.uncons() {
                                        None => {
                                            Ok(List::<List<List<i64>>>::nil())
                                        }
                                        Some((v12, v13)) => {
                                            let m106 = v13;
                                            match m106.uncons() {
                                                None => {
                                                    Ok(List::<List<List<i64>>>::nil())
                                                }
                                                Some((v14, v15)) => {
                                                    let m107 = v15;
                                                    match m107.uncons() {
                                                        None => {
                                                            Ok(List::<List<List<i64>>>::nil())
                                                        }
                                                        Some((v16, v17)) => {
                                                            let m108 = v17;
                                                            match m108.uncons() {
                                                                None => {
                                                                    Ok(List::<List<List<i64>>>::nil())
                                                                }
                                                                Some((v18, _)) => {
                                                                    Ok(List::cons(f52(f53(v1.clone(), 0u64), f21(v3.clone(), 0u64), f21(v2.clone(), 0u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 1u64), f21(v3.clone(), 1u64), f21(v2.clone(), 1u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 2u64), f21(v3.clone(), 2u64), f21(v2.clone(), 2u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 3u64), f21(v3.clone(), 3u64), f21(v2.clone(), 3u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 4u64), f21(v3.clone(), 4u64), f21(v2.clone(), 4u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 5u64), f21(v3.clone(), 5u64), f21(v2.clone(), 5u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 6u64), f21(v3.clone(), 6u64), f21(v2.clone(), 6u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 7u64), f21(v3.clone(), 7u64), f21(v2.clone(), 7u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 8u64), f21(v3.clone(), 8u64), f21(v2.clone(), 8u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 9u64), f21(v3.clone(), 9u64), f21(v2.clone(), 9u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 10u64), f21(v3.clone(), 10u64), f21(v2.clone(), 10u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 11u64), f21(v3.clone(), 11u64), f21(v2.clone(), 11u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 12u64), f21(v3.clone(), 12u64), f21(v2.clone(), 12u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 13u64), f21(v3.clone(), 13u64), f21(v2.clone(), 13u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1.clone(), 14u64), f21(v3.clone(), 14u64), f21(v2.clone(), 14u64), v4.clone(), v6.clone(), v8.clone(), v10.clone(), v12.clone(), v14.clone(), v16.clone(), v18.clone())?, List::cons(f52(f53(v1, 15u64), f21(v3, 15u64), f21(v2, 15u64), v4, v6, v8, v10, v12, v14, v16, v18)?, List::<List<List<i64>>>::nil())))))))))))))))))
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn f29(v0: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    f46(f47(Fn6::F54, List::<List<List<i64>>>::nil(), v0)?)
}

pub fn f30(v0: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    f46(f47(Fn6::F55, List::<List<List<i64>>>::nil(), v0)?)
}

pub fn f31(v0: List<List<i64>>) -> R<List<List<List<i64>>>> {
    let v1: List<List<List<List<i64>>>> = f56();
    let v2: List<i64> = f57();
    let v3: List<i64> = f58();
    Ok(List::cons(f59(f60(f61(f53(v1.clone(), 0u64), 0u64)), f21(v3.clone(), 0u64), f21(v2.clone(), 0u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 1u64), 0u64)), f21(v3.clone(), 1u64), f21(v2.clone(), 1u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 2u64), 0u64)), f21(v3.clone(), 2u64), f21(v2.clone(), 2u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 3u64), 0u64)), f21(v3.clone(), 3u64), f21(v2.clone(), 3u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 4u64), 0u64)), f21(v3.clone(), 4u64), f21(v2.clone(), 4u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 5u64), 0u64)), f21(v3.clone(), 5u64), f21(v2.clone(), 5u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1.clone(), 6u64), 0u64)), f21(v3.clone(), 6u64), f21(v2.clone(), 6u64), v0.clone())?, List::cons(f59(f60(f61(f53(v1, 7u64), 0u64)), f21(v3, 7u64), f21(v2, 7u64), v0)?, List::<List<List<i64>>>::nil())))))))))
}

pub fn f32(v0: Fn3, p112: (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))), p113: List<List<i64>>) -> (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))) {
    let m111 = (p112, p113);
    {
        let mut m111 = m111;
        loop {
            let step = {
                let (v1, v2) = m111;
                let m109 = v2;
                match m109.uncons() {
                    None => {
                        Err::<((((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))), List<List<i64>>), (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))))>(v1)
                    }
                    Some((v3, v4)) => {
                        Ok::<((((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))), List<List<i64>>), (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))))>(({
                            let c110: Fn3 = v0.clone();
                            c110.apply(v1, v3)
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m111 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f33(v0: (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))), v1: List<i64>) -> (((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))), ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>)))) {
    let v2: ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))) = {
        let (h114, _) = v0.clone();
        h114
    };
    let v3: (List<i64>, List<i64>) = {
        let (h115, _) = v2;
        h115
    };
    let v4: (List<i64>, (List<i64>, List<i64>)) = {
        let (_, h116) = v2;
        h116
    };
    let v5: (List<i64>, List<i64>) = {
        let (_, h117) = v4;
        h117
    };
    let v6: ((List<i64>, List<i64>), (List<i64>, (List<i64>, List<i64>))) = {
        let (_, h118) = v0.clone();
        h118
    };
    let v7: (List<i64>, List<i64>) = {
        let (h119, _) = v6;
        h119
    };
    let v8: (List<i64>, (List<i64>, List<i64>)) = {
        let (_, h120) = v6;
        h120
    };
    let v9: (List<i64>, List<i64>) = {
        let (_, h121) = v8;
        h121
    };
    let m122 = v1;
    match m122.uncons() {
        None => {
            v0
        }
        Some((v10, v11)) => {
            let m123 = v11;
            match m123.uncons() {
                None => {
                    v0
                }
                Some((v12, v13)) => {
                    let m124 = v13;
                    match m124.uncons() {
                        None => {
                            v0
                        }
                        Some((v14, v15)) => {
                            let m125 = v15;
                            match m125.uncons() {
                                None => {
                                    v0
                                }
                                Some((v16, v17)) => {
                                    let m126 = v17;
                                    match m126.uncons() {
                                        None => {
                                            v0
                                        }
                                        Some((v18, v19)) => {
                                            let m127 = v19;
                                            match m127.uncons() {
                                                None => {
                                                    v0
                                                }
                                                Some((v20, v21)) => {
                                                    let m128 = v21;
                                                    match m128.uncons() {
                                                        None => {
                                                            v0
                                                        }
                                                        Some((v22, v23)) => {
                                                            let m129 = v23;
                                                            match m129.uncons() {
                                                                None => {
                                                                    v0
                                                                }
                                                                Some((v24, v25)) => {
                                                                    let m130 = v25;
                                                                    match m130.uncons() {
                                                                        None => {
                                                                            v0
                                                                        }
                                                                        Some((v26, v27)) => {
                                                                            let m131 = v27;
                                                                            match m131.uncons() {
                                                                                None => {
                                                                                    v0
                                                                                }
                                                                                Some((v28, _)) => {
                                                                                    (((List::cons(v10, {
                                                                                        let (h132, _) = v3;
                                                                                        h132
                                                                                    }), List::cons(v12, {
                                                                                        let (_, h133) = v3;
                                                                                        h133
                                                                                    })), (List::cons(v14, {
                                                                                        let (h134, _) = v4;
                                                                                        h134
                                                                                    }), (List::cons(v16, {
                                                                                        let (h135, _) = v5;
                                                                                        h135
                                                                                    }), List::cons(v18, {
                                                                                        let (_, h136) = v5;
                                                                                        h136
                                                                                    })))), ((List::cons(v20, {
                                                                                        let (h137, _) = v7;
                                                                                        h137
                                                                                    }), List::cons(v22, {
                                                                                        let (_, h138) = v7;
                                                                                        h138
                                                                                    })), (List::cons(v24, {
                                                                                        let (h139, _) = v8;
                                                                                        h139
                                                                                    }), (List::cons(v26, {
                                                                                        let (h140, _) = v9;
                                                                                        h140
                                                                                    }), List::cons(v28, {
                                                                                        let (_, h141) = v9;
                                                                                        h141
                                                                                    })))))
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn f34(v0: List<i64>) -> R<List<i64>> {
    f62(Fn7::F63, List::<i64>::nil(), v0)
}

pub fn f35(v0: i64, v1: i64, v2: i64, v3: i64) -> R<i64> {
    let v4: i64 = {
        let a153 = {
            let a148 = {
                let a145 = {
                    let a143 = v3;
                    let a144 = {
                        let a142 = v2;
                        int_neg(a142)?
                    };
                    int_sub(a143, a144)?
                };
                let a146 = v0;
                int_mul(a145, a146)?
            };
            let a149 = {
                let a147 = 2147483648i64;
                int_neg(a147)?
            };
            int_sub(a148, a149)?
        };
        let a154 = {
            let a152 = {
                let a150 = v1;
                let a151 = 4294967296i64;
                int_mul(a150, a151)?
            };
            int_neg(a152)?
        };
        int_sub(a153, a154)?
    };
    let v5: i64 = {
        let a155 = v4;
        let a156 = 4294967296i64;
        let a157 = 0i64;
        int_quot(a155, a156, a157)?
    };
    let v6: i64 = {
        let m160 = {
            let a158 = v5;
            let a159 = 0i64;
            compare(a158, a159)
        };
        if match m160 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            0i64
        } else {
            v5
        }
    };
    let v7: i64 = {
        let m163 = {
            let a161 = 255i64;
            let a162 = v6;
            compare(a161, a162)
        };
        if match m163 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            255i64
        } else {
            v6
        }
    };
    Ok(v7)
}

pub fn f36() -> i64 {
    f21(f64(), 0u64)
}

pub fn f37(v0: List<i64>, v1: List<i64>) -> R<i64> {
    let (_, h164) = f65(Fn8::F66, (v1, 0i64), v0)?;
    Ok(h164)
}

pub fn f38() -> i64 {
    f21(f64(), 1u64)
}

pub fn f39() -> i64 {
    f21(f64(), 2u64)
}

pub fn f40() -> i64 {
    f21(f64(), 4u64)
}

pub fn f41() -> i64 {
    f21(f64(), 3u64)
}

pub fn f42(v0: Fn4, p168: List<i64>, p169: List<u64>) -> R<List<i64>> {
    let m167 = (p168, p169);
    {
        let mut m167 = m167;
        loop {
            let step = {
                let (v1, v2) = m167;
                let m165 = v2;
                match m165.uncons() {
                    None => {
                        Err::<(List<i64>, List<u64>), R<List<i64>>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<i64>, List<u64>), R<List<i64>>>(({
                            let c166: Fn4 = v0.clone();
                            c166.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m167 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f43(v0: Bytes, v1: u64, v2: List<i64>, v3: u64) -> R<List<i64>> {
    Ok(List::cons(f67(v0, {
        let a172 = {
            let a170 = v1;
            let a171 = 28u64;
            nat_mul(a170, a171)?
        };
        let a173 = v3;
        nat_add(a172, a173)?
    })?, v2))
}

pub fn f44(v0: Fn5, p177: List<i64>, p178: List<List<List<i64>>>) -> List<i64> {
    let m176 = (p177, p178);
    {
        let mut m176 = m176;
        loop {
            let step = {
                let (v1, v2) = m176;
                let m174 = v2;
                match m174.uncons() {
                    None => {
                        Err::<(List<i64>, List<List<List<i64>>>), List<i64>>(v1)
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<i64>, List<List<List<i64>>>), List<i64>>(({
                            let c175: Fn5 = v0.clone();
                            c175.apply(v1, v3)
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m176 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f45(v0: List<i64>, v1: List<List<i64>>) -> List<i64> {
    f68(v0, v1)
}

pub fn f46(v0: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    f47(Fn6::F69, List::<List<List<i64>>>::nil(), v0)
}

pub fn f47(v0: Fn6, p182: List<List<List<i64>>>, p183: List<List<List<i64>>>) -> R<List<List<List<i64>>>> {
    let m181 = (p182, p183);
    {
        let mut m181 = m181;
        loop {
            let step = {
                let (v1, v2) = m181;
                let m179 = v2;
                match m179.uncons() {
                    None => {
                        Err::<(List<List<List<i64>>>, List<List<List<i64>>>), R<List<List<List<i64>>>>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<List<List<i64>>>, List<List<List<i64>>>), R<List<List<List<i64>>>>>(({
                            let c180: Fn6 = v0.clone();
                            c180.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m181 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f48(v0: List<List<List<i64>>>, v1: List<List<i64>>) -> R<List<List<List<i64>>>> {
    Ok(List::cons(f70(v1)?, v0))
}

pub fn f49() -> List<List<List<List<i64>>>> {
    List::cons(List::cons(List::cons(List::cons(-14i64, List::cons(-26i64, List::cons(-2i64, List::cons(-36i64, List::cons(31i64, List::<i64>::nil()))))), List::cons(List::cons(24i64, List::cons(-47i64, List::cons(-76i64, List::cons(-5i64, List::cons(19i64, List::<i64>::nil()))))), List::cons(List::cons(11i64, List::cons(-3i64, List::cons(-18i64, List::cons(-42i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(20i64, List::cons(0i64, List::cons(23i64, List::cons(-51i64, List::cons(-33i64, List::<i64>::nil()))))), List::cons(List::cons(1i64, List::cons(71i64, List::cons(54i64, List::cons(-15i64, List::cons(-36i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-119i64, List::cons(-76i64, List::cons(-73i64, List::cons(23i64, List::cons(25i64, List::<i64>::nil()))))), List::cons(List::cons(3i64, List::cons(-64i64, List::cons(-18i64, List::cons(6i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(48i64, List::cons(66i64, List::cons(-5i64, List::cons(-38i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(-19i64, List::cons(52i64, List::cons(51i64, List::cons(-41i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(-39i64, List::cons(32i64, List::cons(30i64, List::cons(14i64, List::cons(16i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-44i64, List::cons(-38i64, List::cons(22i64, List::cons(33i64, List::cons(-38i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(-58i64, List::cons(-40i64, List::cons(-17i64, List::cons(-24i64, List::<i64>::nil()))))), List::cons(List::cons(-53i64, List::cons(-62i64, List::cons(-61i64, List::cons(-24i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-73i64, List::cons(-29i64, List::cons(-94i64, List::cons(-38i64, List::cons(-9i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(25i64, List::cons(-31i64, List::cons(-53i64, List::cons(-63i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(29i64, List::cons(-13i64, List::cons(-7i64, List::cons(-6i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(0i64, List::cons(29i64, List::cons(-25i64, List::cons(-15i64, List::<i64>::nil()))))), List::cons(List::cons(22i64, List::cons(7i64, List::cons(-72i64, List::cons(-80i64, List::cons(-59i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(19i64, List::cons(-10i64, List::cons(-86i64, List::cons(-36i64, List::<i64>::nil()))))), List::cons(List::cons(-3i64, List::cons(33i64, List::cons(48i64, List::cons(-19i64, List::cons(15i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(49i64, List::cons(-18i64, List::cons(-39i64, List::cons(-87i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(26i64, List::cons(84i64, List::cons(17i64, List::cons(-63i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-24i64, List::cons(10i64, List::cons(34i64, List::cons(-40i64, List::cons(-40i64, List::<i64>::nil()))))), List::cons(List::cons(-119i64, List::cons(-10i64, List::cons(15i64, List::cons(7i64, List::cons(-5i64, List::<i64>::nil()))))), List::cons(List::cons(-34i64, List::cons(-46i64, List::cons(-27i64, List::cons(10i64, List::cons(4i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(40i64, List::cons(6i64, List::cons(-95i64, List::cons(-63i64, List::cons(-46i64, List::<i64>::nil()))))), List::cons(List::cons(47i64, List::cons(127i64, List::cons(75i64, List::cons(-35i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(-21i64, List::cons(72i64, List::cons(29i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-118i64, List::cons(-87i64, List::cons(-10i64, List::cons(13i64, List::cons(32i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(-38i64, List::cons(-75i64, List::cons(-60i64, List::cons(-9i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(15i64, List::cons(-48i64, List::cons(-81i64, List::cons(-12i64, List::cons(-69i64, List::<i64>::nil()))))), List::cons(List::cons(28i64, List::cons(55i64, List::cons(-28i64, List::cons(-76i64, List::cons(-42i64, List::<i64>::nil()))))), List::cons(List::cons(-24i64, List::cons(1i64, List::cons(15i64, List::cons(13i64, List::cons(-45i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(18i64, List::cons(69i64, List::cons(17i64, List::cons(4i64, List::<i64>::nil()))))), List::cons(List::cons(-27i64, List::cons(-30i64, List::cons(64i64, List::cons(57i64, List::cons(-25i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-70i64, List::cons(41i64, List::cons(15i64, List::cons(-7i64, List::cons(28i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-21i64, List::cons(-16i64, List::cons(14i64, List::cons(24i64, List::<i64>::nil()))))), List::cons(List::cons(17i64, List::cons(-43i64, List::cons(-39i64, List::cons(6i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(-29i64, List::cons(8i64, List::cons(-36i64, List::cons(-64i64, List::cons(-76i64, List::<i64>::nil()))))), List::cons(List::cons(37i64, List::cons(22i64, List::cons(-35i64, List::cons(-41i64, List::cons(-49i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(23i64, List::cons(66i64, List::cons(-6i64, List::cons(-4i64, List::cons(-49i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-4i64, List::cons(-11i64, List::cons(42i64, List::cons(78i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(-121i64, List::cons(-24i64, List::cons(46i64, List::cons(63i64, List::<i64>::nil()))))), List::cons(List::cons(-43i64, List::cons(-59i64, List::cons(-13i64, List::cons(28i64, List::cons(67i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-62i64, List::cons(-41i64, List::cons(-31i64, List::cons(-1i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-113i64, List::cons(-95i64, List::cons(-127i64, List::cons(-10i64, List::cons(-44i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-20i64, List::cons(-82i64, List::cons(-18i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(11i64, List::cons(42i64, List::cons(-12i64, List::cons(-29i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(6i64, List::cons(71i64, List::cons(-3i64, List::cons(-53i64, List::cons(-56i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(-47i64, List::cons(-4i64, List::cons(-10i64, List::cons(-26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-68i64, List::cons(-78i64, List::cons(-57i64, List::cons(-17i64, List::cons(29i64, List::<i64>::nil()))))), List::cons(List::cons(-32i64, List::cons(-52i64, List::cons(-48i64, List::cons(1i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-2i64, List::cons(64i64, List::cons(20i64, List::cons(51i64, List::cons(85i64, List::<i64>::nil()))))), List::cons(List::cons(-18i64, List::cons(27i64, List::cons(45i64, List::cons(42i64, List::cons(-3i64, List::<i64>::nil()))))), List::cons(List::cons(39i64, List::cons(-5i64, List::cons(-24i64, List::cons(-10i64, List::cons(-47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(42i64, List::cons(9i64, List::cons(-22i64, List::cons(-48i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(2i64, List::cons(-43i64, List::cons(35i64, List::cons(73i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(-39i64, List::cons(-7i64, List::cons(67i64, List::cons(74i64, List::<i64>::nil()))))), List::cons(List::cons(-70i64, List::cons(-3i64, List::cons(-60i64, List::cons(-27i64, List::cons(-55i64, List::<i64>::nil()))))), List::cons(List::cons(-61i64, List::cons(-95i64, List::cons(-34i64, List::cons(-37i64, List::cons(13i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(4i64, List::cons(-28i64, List::cons(-50i64, List::cons(-50i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(31i64, List::cons(71i64, List::cons(103i64, List::cons(-49i64, List::cons(-9i64, List::<i64>::nil()))))), List::cons(List::cons(47i64, List::cons(10i64, List::cons(63i64, List::cons(33i64, List::cons(39i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(-57i64, List::cons(-66i64, List::cons(-47i64, List::cons(-60i64, List::<i64>::nil()))))), List::cons(List::cons(-31i64, List::cons(-21i64, List::cons(-56i64, List::cons(-69i64, List::cons(-19i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-65i64, List::cons(-27i64, List::cons(-41i64, List::cons(-37i64, List::cons(-46i64, List::<i64>::nil()))))), List::cons(List::cons(31i64, List::cons(37i64, List::cons(70i64, List::cons(-9i64, List::cons(14i64, List::<i64>::nil()))))), List::cons(List::cons(48i64, List::cons(28i64, List::cons(70i64, List::cons(-7i64, List::cons(59i64, List::<i64>::nil()))))), List::cons(List::cons(23i64, List::cons(15i64, List::cons(-12i64, List::cons(-14i64, List::cons(-70i64, List::<i64>::nil()))))), List::cons(List::cons(-11i64, List::cons(13i64, List::cons(-24i64, List::cons(-80i64, List::cons(-28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-53i64, List::cons(-73i64, List::cons(32i64, List::cons(-10i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(42i64, List::cons(67i64, List::cons(-15i64, List::cons(-13i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(-21i64, List::cons(3i64, List::cons(75i64, List::cons(42i64, List::<i64>::nil()))))), List::cons(List::cons(-3i64, List::cons(-44i64, List::cons(34i64, List::cons(23i64, List::cons(-27i64, List::<i64>::nil()))))), List::cons(List::cons(15i64, List::cons(-14i64, List::cons(-58i64, List::cons(-51i64, List::cons(-16i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-26i64, List::cons(8i64, List::cons(-27i64, List::cons(-57i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(-74i64, List::cons(-85i64, List::cons(-33i64, List::cons(0i64, List::<i64>::nil()))))), List::cons(List::cons(-24i64, List::cons(35i64, List::cons(30i64, List::cons(-12i64, List::cons(39i64, List::<i64>::nil()))))), List::cons(List::cons(27i64, List::cons(83i64, List::cons(62i64, List::cons(64i64, List::cons(12i64, List::<i64>::nil()))))), List::cons(List::cons(-46i64, List::cons(-29i64, List::cons(-33i64, List::cons(-60i64, List::cons(-83i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-39i64, List::cons(-7i64, List::cons(24i64, List::cons(-2i64, List::cons(-4i64, List::<i64>::nil()))))), List::cons(List::cons(-45i64, List::cons(-15i64, List::cons(-20i64, List::cons(-55i64, List::cons(27i64, List::<i64>::nil()))))), List::cons(List::cons(-127i64, List::cons(-77i64, List::cons(-36i64, List::cons(3i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(-57i64, List::cons(-42i64, List::cons(-29i64, List::cons(-23i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(-59i64, List::cons(-4i64, List::cons(7i64, List::cons(52i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-43i64, List::cons(78i64, List::cons(55i64, List::cons(-59i64, List::cons(-43i64, List::<i64>::nil()))))), List::cons(List::cons(-54i64, List::cons(50i64, List::cons(42i64, List::cons(15i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(-67i64, List::cons(17i64, List::cons(73i64, List::cons(9i64, List::cons(42i64, List::<i64>::nil()))))), List::cons(List::cons(-81i64, List::cons(-65i64, List::cons(-18i64, List::cons(-49i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(-18i64, List::cons(-14i64, List::cons(-7i64, List::cons(-47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(23i64, List::cons(-3i64, List::cons(-46i64, List::cons(-8i64, List::cons(-20i64, List::<i64>::nil()))))), List::cons(List::cons(30i64, List::cons(8i64, List::cons(-38i64, List::cons(-31i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(76i64, List::cons(40i64, List::cons(29i64, List::cons(43i64, List::cons(54i64, List::<i64>::nil()))))), List::cons(List::cons(-6i64, List::cons(-13i64, List::cons(-5i64, List::cons(27i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(26i64, List::cons(-16i64, List::cons(-29i64, List::cons(-33i64, List::cons(-18i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(20i64, List::cons(5i64, List::cons(27i64, List::cons(21i64, List::cons(39i64, List::<i64>::nil()))))), List::cons(List::cons(-74i64, List::cons(-48i64, List::cons(-18i64, List::cons(12i64, List::cons(50i64, List::<i64>::nil()))))), List::cons(List::cons(-55i64, List::cons(-71i64, List::cons(-98i64, List::cons(-32i64, List::cons(-17i64, List::<i64>::nil()))))), List::cons(List::cons(63i64, List::cons(24i64, List::cons(-15i64, List::cons(-34i64, List::cons(-63i64, List::<i64>::nil()))))), List::cons(List::cons(66i64, List::cons(11i64, List::cons(16i64, List::cons(45i64, List::cons(44i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(22i64, List::cons(6i64, List::cons(-19i64, List::cons(19i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(-16i64, List::cons(-31i64, List::cons(-21i64, List::cons(4i64, List::<i64>::nil()))))), List::cons(List::cons(9i64, List::cons(-41i64, List::cons(-61i64, List::cons(-92i64, List::cons(-45i64, List::<i64>::nil()))))), List::cons(List::cons(35i64, List::cons(26i64, List::cons(-25i64, List::cons(-39i64, List::cons(-100i64, List::<i64>::nil()))))), List::cons(List::cons(20i64, List::cons(29i64, List::cons(12i64, List::cons(52i64, List::cons(26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-1i64, List::cons(1i64, List::cons(-47i64, List::cons(23i64, List::cons(-22i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-40i64, List::cons(-10i64, List::cons(-12i64, List::cons(-13i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(5i64, List::cons(-32i64, List::cons(-48i64, List::cons(-67i64, List::<i64>::nil()))))), List::cons(List::cons(24i64, List::cons(57i64, List::cons(24i64, List::cons(-10i64, List::cons(-59i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(10i64, List::cons(54i64, List::cons(17i64, List::cons(76i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-17i64, List::cons(-15i64, List::cons(-3i64, List::cons(56i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-19i64, List::cons(1i64, List::cons(-16i64, List::cons(-75i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(-55i64, List::cons(-40i64, List::cons(-68i64, List::cons(-71i64, List::<i64>::nil()))))), List::cons(List::cons(-54i64, List::cons(-18i64, List::cons(-49i64, List::cons(-68i64, List::cons(-66i64, List::<i64>::nil()))))), List::cons(List::cons(-46i64, List::cons(56i64, List::cons(5i64, List::cons(0i64, List::cons(3i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(16i64, List::cons(-8i64, List::cons(-52i64, List::cons(-51i64, List::cons(-52i64, List::<i64>::nil()))))), List::cons(List::cons(-5i64, List::cons(13i64, List::cons(1i64, List::cons(-13i64, List::cons(59i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(13i64, List::cons(67i64, List::cons(86i64, List::cons(51i64, List::<i64>::nil()))))), List::cons(List::cons(-104i64, List::cons(-61i64, List::cons(-26i64, List::cons(-11i64, List::cons(7i64, List::<i64>::nil()))))), List::cons(List::cons(22i64, List::cons(-56i64, List::cons(-57i64, List::cons(2i64, List::cons(-5i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(105i64, List::cons(16i64, List::cons(-32i64, List::cons(-18i64, List::cons(-50i64, List::<i64>::nil()))))), List::cons(List::cons(-3i64, List::cons(-65i64, List::cons(27i64, List::cons(-31i64, List::cons(-42i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-50i64, List::cons(25i64, List::cons(18i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(-4i64, List::cons(-39i64, List::cons(48i64, List::cons(-11i64, List::cons(-6i64, List::<i64>::nil()))))), List::cons(List::cons(-52i64, List::cons(-103i64, List::cons(-70i64, List::cons(6i64, List::cons(-71i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(22i64, List::cons(39i64, List::cons(39i64, List::cons(-16i64, List::cons(0i64, List::<i64>::nil()))))), List::cons(List::cons(30i64, List::cons(81i64, List::cons(13i64, List::cons(-29i64, List::cons(83i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(20i64, List::cons(91i64, List::cons(-65i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(-47i64, List::cons(5i64, List::cons(8i64, List::cons(-90i64, List::cons(-48i64, List::<i64>::nil()))))), List::cons(List::cons(-36i64, List::cons(-52i64, List::cons(-15i64, List::cons(-28i64, List::cons(-107i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-26i64, List::cons(-46i64, List::cons(19i64, List::cons(-20i64, List::cons(33i64, List::<i64>::nil()))))), List::cons(List::cons(10i64, List::cons(-12i64, List::cons(-13i64, List::cons(-46i64, List::cons(14i64, List::<i64>::nil()))))), List::cons(List::cons(-60i64, List::cons(-30i64, List::cons(-8i64, List::cons(-3i64, List::cons(-57i64, List::<i64>::nil()))))), List::cons(List::cons(10i64, List::cons(17i64, List::cons(18i64, List::cons(28i64, List::cons(-23i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(6i64, List::cons(7i64, List::cons(27i64, List::cons(23i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(23i64, List::cons(61i64, List::cons(41i64, List::cons(-25i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(-7i64, List::cons(20i64, List::cons(5i64, List::cons(-62i64, List::cons(-122i64, List::<i64>::nil()))))), List::cons(List::cons(17i64, List::cons(46i64, List::cons(-5i64, List::cons(-15i64, List::cons(-58i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-30i64, List::cons(-75i64, List::cons(-34i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(-60i64, List::cons(-66i64, List::cons(-28i64, List::cons(-35i64, List::cons(-62i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-36i64, List::cons(-19i64, List::cons(31i64, List::cons(-1i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(-86i64, List::cons(-86i64, List::cons(33i64, List::cons(52i64, List::cons(-48i64, List::<i64>::nil()))))), List::cons(List::cons(-31i64, List::cons(-18i64, List::cons(-53i64, List::cons(34i64, List::cons(-40i64, List::<i64>::nil()))))), List::cons(List::cons(-71i64, List::cons(-30i64, List::cons(-32i64, List::cons(-32i64, List::cons(-28i64, List::<i64>::nil()))))), List::cons(List::cons(-31i64, List::cons(-39i64, List::cons(-22i64, List::cons(-10i64, List::cons(-63i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-43i64, List::cons(-70i64, List::cons(-26i64, List::cons(7i64, List::cons(50i64, List::<i64>::nil()))))), List::cons(List::cons(-49i64, List::cons(-74i64, List::cons(-58i64, List::cons(26i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-59i64, List::cons(-11i64, List::cons(-44i64, List::cons(-14i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-88i64, List::cons(-52i64, List::cons(-58i64, List::cons(-72i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(-64i64, List::cons(-19i64, List::cons(-8i64, List::cons(-28i64, List::cons(-6i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-67i64, List::cons(-53i64, List::cons(-16i64, List::cons(50i64, List::cons(-33i64, List::<i64>::nil()))))), List::cons(List::cons(-57i64, List::cons(-25i64, List::cons(8i64, List::cons(98i64, List::cons(-6i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-5i64, List::cons(22i64, List::cons(127i64, List::cons(60i64, List::<i64>::nil()))))), List::cons(List::cons(-47i64, List::cons(-25i64, List::cons(59i64, List::cons(80i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(-7i64, List::cons(9i64, List::cons(-34i64, List::cons(-24i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(2i64, List::cons(-9i64, List::cons(63i64, List::cons(32i64, List::cons(19i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(24i64, List::cons(0i64, List::cons(60i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-65i64, List::cons(-34i64, List::cons(47i64, List::cons(-12i64, List::cons(-17i64, List::<i64>::nil()))))), List::cons(List::cons(-18i64, List::cons(53i64, List::cons(54i64, List::cons(-22i64, List::cons(-48i64, List::<i64>::nil()))))), List::cons(List::cons(30i64, List::cons(-27i64, List::cons(12i64, List::cons(-38i64, List::cons(-55i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-11i64, List::cons(-37i64, List::cons(-20i64, List::cons(-4i64, List::cons(-57i64, List::<i64>::nil()))))), List::cons(List::cons(54i64, List::cons(70i64, List::cons(34i64, List::cons(26i64, List::cons(-37i64, List::<i64>::nil()))))), List::cons(List::cons(53i64, List::cons(65i64, List::cons(17i64, List::cons(79i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(-23i64, List::cons(-9i64, List::cons(117i64, List::cons(36i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(-55i64, List::cons(-5i64, List::cons(32i64, List::cons(2i64, List::cons(-18i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-1i64, List::cons(-43i64, List::cons(-20i64, List::cons(-60i64, List::cons(-15i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(-16i64, List::cons(30i64, List::cons(56i64, List::cons(83i64, List::<i64>::nil()))))), List::cons(List::cons(45i64, List::cons(-33i64, List::cons(-2i64, List::cons(4i64, List::cons(9i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(-45i64, List::cons(-81i64, List::cons(-62i64, List::cons(-71i64, List::<i64>::nil()))))), List::cons(List::cons(59i64, List::cons(41i64, List::cons(-47i64, List::cons(-67i64, List::cons(-90i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-22i64, List::cons(-16i64, List::cons(22i64, List::cons(51i64, List::cons(50i64, List::<i64>::nil()))))), List::cons(List::cons(-14i64, List::cons(-51i64, List::cons(-48i64, List::cons(-26i64, List::cons(-3i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(-36i64, List::cons(-89i64, List::cons(-44i64, List::cons(-21i64, List::<i64>::nil()))))), List::cons(List::cons(-22i64, List::cons(14i64, List::cons(22i64, List::cons(4i64, List::cons(0i64, List::<i64>::nil()))))), List::cons(List::cons(82i64, List::cons(127i64, List::cons(102i64, List::cons(16i64, List::cons(-28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-28i64, List::cons(-25i64, List::cons(-24i64, List::cons(-47i64, List::cons(-21i64, List::<i64>::nil()))))), List::cons(List::cons(-49i64, List::cons(5i64, List::cons(5i64, List::cons(-32i64, List::cons(-46i64, List::<i64>::nil()))))), List::cons(List::cons(-41i64, List::cons(-4i64, List::cons(-8i64, List::cons(37i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-8i64, List::cons(8i64, List::cons(-18i64, List::cons(1i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(-40i64, List::cons(-72i64, List::cons(-33i64, List::cons(-82i64, List::cons(-21i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(8i64, List::cons(90i64, List::cons(74i64, List::cons(35i64, List::cons(29i64, List::<i64>::nil()))))), List::cons(List::cons(-1i64, List::cons(21i64, List::cons(9i64, List::cons(-10i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(11i64, List::cons(-18i64, List::cons(26i64, List::cons(-21i64, List::<i64>::nil()))))), List::cons(List::cons(12i64, List::cons(35i64, List::cons(-1i64, List::cons(-16i64, List::cons(-20i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-5i64, List::cons(-66i64, List::cons(-81i64, List::cons(-72i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-11i64, List::cons(30i64, List::cons(56i64, List::cons(49i64, List::cons(75i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(60i64, List::cons(23i64, List::cons(69i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(-5i64, List::cons(-30i64, List::cons(-29i64, List::cons(2i64, List::cons(-38i64, List::<i64>::nil()))))), List::cons(List::cons(30i64, List::cons(49i64, List::cons(-29i64, List::cons(-81i64, List::cons(-62i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(12i64, List::cons(-29i64, List::cons(-48i64, List::cons(-22i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-33i64, List::cons(-10i64, List::cons(11i64, List::cons(-28i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(-39i64, List::cons(-46i64, List::cons(2i64, List::cons(16i64, List::cons(6i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(-32i64, List::cons(11i64, List::cons(20i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(-34i64, List::cons(-71i64, List::cons(14i64, List::cons(25i64, List::<i64>::nil()))))), List::cons(List::cons(-69i64, List::cons(-31i64, List::cons(-33i64, List::cons(-30i64, List::cons(-9i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(58i64, List::cons(14i64, List::cons(-6i64, List::cons(-41i64, List::cons(-52i64, List::<i64>::nil()))))), List::cons(List::cons(55i64, List::cons(33i64, List::cons(-5i64, List::cons(-42i64, List::cons(-67i64, List::<i64>::nil()))))), List::cons(List::cons(-36i64, List::cons(-28i64, List::cons(-39i64, List::cons(-18i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(-50i64, List::cons(-21i64, List::cons(17i64, List::cons(25i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(24i64, List::cons(100i64, List::cons(49i64, List::cons(-12i64, List::cons(-39i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(74i64, List::cons(91i64, List::cons(33i64, List::cons(84i64, List::cons(117i64, List::<i64>::nil()))))), List::cons(List::cons(-18i64, List::cons(27i64, List::cons(-29i64, List::cons(-21i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(20i64, List::cons(-91i64, List::cons(-127i64, List::cons(-60i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-58i64, List::cons(-57i64, List::cons(-64i64, List::cons(-92i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(-44i64, List::cons(-50i64, List::cons(-25i64, List::cons(-93i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(30i64, List::cons(83i64, List::cons(26i64, List::cons(-30i64, List::cons(-33i64, List::<i64>::nil()))))), List::cons(List::cons(32i64, List::cons(46i64, List::cons(54i64, List::cons(-5i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(-25i64, List::cons(63i64, List::cons(90i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(17i64, List::cons(3i64, List::cons(16i64, List::cons(63i64, List::cons(12i64, List::<i64>::nil()))))), List::cons(List::cons(-1i64, List::cons(0i64, List::cons(80i64, List::cons(8i64, List::cons(-10i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-58i64, List::cons(-61i64, List::cons(-117i64, List::cons(-56i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-37i64, List::cons(-63i64, List::cons(-72i64, List::cons(-19i64, List::cons(-37i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(19i64, List::cons(-6i64, List::cons(-24i64, List::cons(47i64, List::<i64>::nil()))))), List::cons(List::cons(39i64, List::cons(15i64, List::cons(-43i64, List::cons(-50i64, List::cons(58i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-44i64, List::cons(-72i64, List::cons(13i64, List::cons(47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(88i64, List::cons(3i64, List::cons(17i64, List::cons(-43i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(-28i64, List::cons(26i64, List::cons(-35i64, List::cons(-16i64, List::<i64>::nil()))))), List::cons(List::cons(-28i64, List::cons(-8i64, List::cons(-28i64, List::cons(-2i64, List::cons(-51i64, List::<i64>::nil()))))), List::cons(List::cons(-18i64, List::cons(-8i64, List::cons(-77i64, List::cons(-51i64, List::cons(-105i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(-62i64, List::cons(-5i64, List::cons(-44i64, List::cons(-47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-37i64, List::cons(-77i64, List::cons(-12i64, List::cons(45i64, List::cons(32i64, List::<i64>::nil()))))), List::cons(List::cons(23i64, List::cons(-56i64, List::cons(-101i64, List::cons(39i64, List::cons(62i64, List::<i64>::nil()))))), List::cons(List::cons(9i64, List::cons(-3i64, List::cons(-65i64, List::cons(-4i64, List::cons(48i64, List::<i64>::nil()))))), List::cons(List::cons(44i64, List::cons(18i64, List::cons(-44i64, List::cons(4i64, List::cons(10i64, List::<i64>::nil()))))), List::cons(List::cons(-7i64, List::cons(-7i64, List::cons(-3i64, List::cons(12i64, List::cons(2i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(30i64, List::cons(-47i64, List::cons(-98i64, List::cons(-23i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(-2i64, List::cons(-47i64, List::cons(-106i64, List::cons(-62i64, List::cons(35i64, List::<i64>::nil()))))), List::cons(List::cons(20i64, List::cons(-33i64, List::cons(-74i64, List::cons(-32i64, List::cons(95i64, List::<i64>::nil()))))), List::cons(List::cons(27i64, List::cons(26i64, List::cons(0i64, List::cons(13i64, List::cons(31i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(20i64, List::cons(11i64, List::cons(-5i64, List::cons(-11i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-44i64, List::cons(35i64, List::cons(59i64, List::cons(-2i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(38i64, List::cons(19i64, List::cons(-41i64, List::cons(14i64, List::cons(45i64, List::<i64>::nil()))))), List::cons(List::cons(47i64, List::cons(-33i64, List::cons(-40i64, List::cons(-20i64, List::cons(35i64, List::<i64>::nil()))))), List::cons(List::cons(-28i64, List::cons(-9i64, List::cons(-20i64, List::cons(-15i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-45i64, List::cons(33i64, List::cons(0i64, List::cons(42i64, List::cons(-4i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(22i64, List::cons(-2i64, List::cons(-27i64, List::cons(-6i64, List::cons(35i64, List::<i64>::nil()))))), List::cons(List::cons(37i64, List::cons(22i64, List::cons(25i64, List::cons(15i64, List::cons(14i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(11i64, List::cons(17i64, List::cons(23i64, List::cons(57i64, List::<i64>::nil()))))), List::cons(List::cons(52i64, List::cons(-18i64, List::cons(-4i64, List::cons(28i64, List::cons(57i64, List::<i64>::nil()))))), List::cons(List::cons(-27i64, List::cons(-45i64, List::cons(-65i64, List::cons(-19i64, List::cons(-22i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(20i64, List::cons(11i64, List::cons(-16i64, List::cons(-56i64, List::cons(-40i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(4i64, List::cons(-36i64, List::cons(32i64, List::cons(24i64, List::<i64>::nil()))))), List::cons(List::cons(-22i64, List::cons(-19i64, List::cons(6i64, List::cons(74i64, List::cons(75i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-26i64, List::cons(50i64, List::cons(-4i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-46i64, List::cons(4i64, List::cons(-2i64, List::cons(-104i64, List::cons(-94i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(6i64, List::cons(-30i64, List::cons(-51i64, List::cons(-63i64, List::cons(-76i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-77i64, List::cons(-54i64, List::cons(-17i64, List::cons(-24i64, List::<i64>::nil()))))), List::cons(List::cons(-34i64, List::cons(-20i64, List::cons(-4i64, List::cons(-34i64, List::cons(26i64, List::<i64>::nil()))))), List::cons(List::cons(-48i64, List::cons(30i64, List::cons(36i64, List::cons(-34i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(3i64, List::cons(4i64, List::cons(-32i64, List::cons(-45i64, List::cons(28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-53i64, List::cons(-1i64, List::cons(-21i64, List::cons(-4i64, List::cons(56i64, List::<i64>::nil()))))), List::cons(List::cons(-51i64, List::cons(-43i64, List::cons(-17i64, List::cons(-33i64, List::cons(34i64, List::<i64>::nil()))))), List::cons(List::cons(-39i64, List::cons(-27i64, List::cons(-17i64, List::cons(25i64, List::cons(114i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(-49i64, List::cons(-43i64, List::cons(-34i64, List::cons(-15i64, List::<i64>::nil()))))), List::cons(List::cons(-53i64, List::cons(-78i64, List::cons(-36i64, List::cons(3i64, List::cons(42i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(15i64, List::cons(-56i64, List::cons(-37i64, List::cons(-13i64, List::cons(17i64, List::<i64>::nil()))))), List::cons(List::cons(-6i64, List::cons(-54i64, List::cons(-34i64, List::cons(54i64, List::cons(77i64, List::<i64>::nil()))))), List::cons(List::cons(-102i64, List::cons(0i64, List::cons(42i64, List::cons(39i64, List::cons(-44i64, List::<i64>::nil()))))), List::cons(List::cons(-58i64, List::cons(-32i64, List::cons(8i64, List::cons(-22i64, List::cons(-62i64, List::<i64>::nil()))))), List::cons(List::cons(-54i64, List::cons(-29i64, List::cons(-20i64, List::cons(-127i64, List::cons(-67i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(24i64, List::cons(-16i64, List::cons(-44i64, List::cons(-25i64, List::cons(61i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(-35i64, List::cons(-30i64, List::cons(16i64, List::cons(50i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(-29i64, List::cons(-23i64, List::cons(-1i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(-17i64, List::cons(-28i64, List::cons(19i64, List::cons(0i64, List::<i64>::nil()))))), List::cons(List::cons(36i64, List::cons(-21i64, List::cons(13i64, List::cons(-19i64, List::cons(9i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(17i64, List::cons(5i64, List::cons(-2i64, List::cons(-1i64, List::cons(38i64, List::<i64>::nil()))))), List::cons(List::cons(-23i64, List::cons(-4i64, List::cons(-1i64, List::cons(11i64, List::cons(34i64, List::<i64>::nil()))))), List::cons(List::cons(-50i64, List::cons(10i64, List::cons(20i64, List::cons(-10i64, List::cons(53i64, List::<i64>::nil()))))), List::cons(List::cons(-14i64, List::cons(-34i64, List::cons(-44i64, List::cons(21i64, List::cons(9i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(15i64, List::cons(-38i64, List::cons(-13i64, List::cons(6i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(25i64, List::cons(23i64, List::cons(-48i64, List::cons(-85i64, List::cons(-45i64, List::<i64>::nil()))))), List::cons(List::cons(65i64, List::cons(29i64, List::cons(-32i64, List::cons(-69i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(87i64, List::cons(-3i64, List::cons(-35i64, List::cons(-6i64, List::cons(-41i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(-43i64, List::cons(9i64, List::cons(94i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-23i64, List::cons(-43i64, List::cons(107i64, List::cons(22i64, List::cons(-1i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-45i64, List::cons(-46i64, List::cons(-66i64, List::cons(-50i64, List::cons(-56i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(-79i64, List::cons(-38i64, List::cons(-42i64, List::cons(-6i64, List::<i64>::nil()))))), List::cons(List::cons(-41i64, List::cons(-89i64, List::cons(4i64, List::cons(66i64, List::cons(108i64, List::<i64>::nil()))))), List::cons(List::cons(-46i64, List::cons(-42i64, List::cons(39i64, List::cons(13i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-84i64, List::cons(-5i64, List::cons(22i64, List::cons(3i64, List::cons(-11i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(9i64, List::cons(33i64, List::cons(-3i64, List::cons(-8i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(17i64, List::cons(31i64, List::cons(-31i64, List::cons(-37i64, List::cons(-85i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(109i64, List::cons(12i64, List::cons(-60i64, List::cons(39i64, List::<i64>::nil()))))), List::cons(List::cons(51i64, List::cons(57i64, List::cons(-37i64, List::cons(81i64, List::cons(27i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(-3i64, List::cons(88i64, List::cons(16i64, List::cons(48i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-42i64, List::cons(17i64, List::cons(-45i64, List::cons(-47i64, List::cons(93i64, List::<i64>::nil()))))), List::cons(List::cons(53i64, List::cons(5i64, List::cons(-65i64, List::cons(-44i64, List::cons(78i64, List::<i64>::nil()))))), List::cons(List::cons(47i64, List::cons(-89i64, List::cons(-28i64, List::cons(38i64, List::cons(124i64, List::<i64>::nil()))))), List::cons(List::cons(55i64, List::cons(-65i64, List::cons(27i64, List::cons(-15i64, List::cons(113i64, List::<i64>::nil()))))), List::cons(List::cons(-85i64, List::cons(-36i64, List::cons(-7i64, List::cons(46i64, List::cons(3i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-20i64, List::cons(-15i64, List::cons(7i64, List::cons(27i64, List::cons(-13i64, List::<i64>::nil()))))), List::cons(List::cons(-70i64, List::cons(-98i64, List::cons(21i64, List::cons(2i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(-71i64, List::cons(-28i64, List::cons(20i64, List::cons(-13i64, List::cons(-92i64, List::<i64>::nil()))))), List::cons(List::cons(51i64, List::cons(25i64, List::cons(-12i64, List::cons(-78i64, List::cons(-72i64, List::<i64>::nil()))))), List::cons(List::cons(63i64, List::cons(-4i64, List::cons(-62i64, List::cons(6i64, List::cons(-13i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(26i64, List::cons(53i64, List::cons(81i64, List::cons(34i64, List::cons(9i64, List::<i64>::nil()))))), List::cons(List::cons(9i64, List::cons(17i64, List::cons(4i64, List::cons(-41i64, List::cons(47i64, List::<i64>::nil()))))), List::cons(List::cons(11i64, List::cons(29i64, List::cons(-63i64, List::cons(-92i64, List::cons(36i64, List::<i64>::nil()))))), List::cons(List::cons(-41i64, List::cons(-82i64, List::cons(-92i64, List::cons(71i64, List::cons(107i64, List::<i64>::nil()))))), List::cons(List::cons(-49i64, List::cons(-61i64, List::cons(-66i64, List::cons(21i64, List::cons(30i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-44i64, List::cons(42i64, List::cons(88i64, List::cons(122i64, List::cons(-4i64, List::<i64>::nil()))))), List::cons(List::cons(-74i64, List::cons(-40i64, List::cons(-6i64, List::cons(-31i64, List::cons(-79i64, List::<i64>::nil()))))), List::cons(List::cons(0i64, List::cons(-35i64, List::cons(-103i64, List::cons(-91i64, List::cons(-106i64, List::<i64>::nil()))))), List::cons(List::cons(-71i64, List::cons(-89i64, List::cons(-93i64, List::cons(-38i64, List::cons(-55i64, List::<i64>::nil()))))), List::cons(List::cons(-48i64, List::cons(-125i64, List::cons(-127i64, List::cons(-10i64, List::cons(-16i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(48i64, List::cons(24i64, List::cons(42i64, List::cons(66i64, List::cons(74i64, List::<i64>::nil()))))), List::cons(List::cons(-56i64, List::cons(-50i64, List::cons(-17i64, List::cons(23i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-65i64, List::cons(-22i64, List::cons(-82i64, List::cons(-40i64, List::cons(-97i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(-64i64, List::cons(-99i64, List::cons(-62i64, List::cons(-21i64, List::<i64>::nil()))))), List::cons(List::cons(-92i64, List::cons(-124i64, List::cons(-119i64, List::cons(-48i64, List::cons(-54i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-16i64, List::cons(-65i64, List::cons(-7i64, List::cons(33i64, List::cons(7i64, List::<i64>::nil()))))), List::cons(List::cons(-76i64, List::cons(8i64, List::cons(-12i64, List::cons(-50i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(-63i64, List::cons(46i64, List::cons(34i64, List::cons(-1i64, List::cons(-50i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(54i64, List::cons(28i64, List::cons(-23i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(-72i64, List::cons(22i64, List::cons(-55i64, List::cons(50i64, List::cons(13i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-102i64, List::cons(28i64, List::cons(12i64, List::cons(7i64, List::cons(-44i64, List::<i64>::nil()))))), List::cons(List::cons(-27i64, List::cons(60i64, List::cons(64i64, List::cons(54i64, List::cons(-64i64, List::<i64>::nil()))))), List::cons(List::cons(26i64, List::cons(51i64, List::cons(-4i64, List::cons(-77i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(68i64, List::cons(0i64, List::cons(-87i64, List::cons(-52i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(38i64, List::cons(-113i64, List::cons(-54i64, List::cons(1i64, List::cons(53i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-53i64, List::cons(-15i64, List::cons(-51i64, List::cons(10i64, List::cons(22i64, List::<i64>::nil()))))), List::cons(List::cons(-40i64, List::cons(-2i64, List::cons(-72i64, List::cons(-56i64, List::cons(-45i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(16i64, List::cons(-74i64, List::cons(-40i64, List::cons(-53i64, List::<i64>::nil()))))), List::cons(List::cons(-22i64, List::cons(-23i64, List::cons(49i64, List::cons(127i64, List::cons(25i64, List::<i64>::nil()))))), List::cons(List::cons(-2i64, List::cons(53i64, List::cons(92i64, List::cons(15i64, List::cons(11i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-57i64, List::cons(36i64, List::cons(15i64, List::cons(44i64, List::cons(21i64, List::<i64>::nil()))))), List::cons(List::cons(-4i64, List::cons(-25i64, List::cons(35i64, List::cons(69i64, List::cons(26i64, List::<i64>::nil()))))), List::cons(List::cons(-6i64, List::cons(-5i64, List::cons(-16i64, List::cons(56i64, List::cons(36i64, List::<i64>::nil()))))), List::cons(List::cons(-45i64, List::cons(-4i64, List::cons(25i64, List::cons(-64i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(25i64, List::cons(-11i64, List::cons(-62i64, List::cons(-43i64, List::cons(26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-39i64, List::cons(11i64, List::cons(24i64, List::cons(23i64, List::cons(-3i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-15i64, List::cons(5i64, List::cons(-23i64, List::cons(-89i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(38i64, List::cons(44i64, List::cons(-49i64, List::cons(-48i64, List::<i64>::nil()))))), List::cons(List::cons(48i64, List::cons(26i64, List::cons(-35i64, List::cons(-64i64, List::cons(-44i64, List::<i64>::nil()))))), List::cons(List::cons(-18i64, List::cons(-25i64, List::cons(-72i64, List::cons(-58i64, List::cons(-37i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-51i64, List::cons(2i64, List::cons(11i64, List::cons(-2i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(-12i64, List::cons(7i64, List::cons(-2i64, List::cons(-42i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(-24i64, List::cons(-5i64, List::cons(-15i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-45i64, List::cons(2i64, List::cons(12i64, List::cons(45i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(31i64, List::cons(55i64, List::cons(65i64, List::cons(46i64, List::cons(-18i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-5i64, List::cons(25i64, List::cons(-2i64, List::cons(-6i64, List::cons(68i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(54i64, List::cons(43i64, List::cons(-38i64, List::cons(16i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-44i64, List::cons(-17i64, List::cons(-10i64, List::cons(20i64, List::<i64>::nil()))))), List::cons(List::cons(-77i64, List::cons(23i64, List::cons(-31i64, List::cons(10i64, List::cons(-34i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(-16i64, List::cons(-10i64, List::cons(-3i64, List::cons(-26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-5i64, List::cons(0i64, List::cons(-6i64, List::cons(-18i64, List::cons(75i64, List::<i64>::nil()))))), List::cons(List::cons(-6i64, List::cons(41i64, List::cons(40i64, List::cons(13i64, List::cons(56i64, List::<i64>::nil()))))), List::cons(List::cons(12i64, List::cons(-19i64, List::cons(-1i64, List::cons(-25i64, List::cons(-22i64, List::<i64>::nil()))))), List::cons(List::cons(-31i64, List::cons(6i64, List::cons(22i64, List::cons(-21i64, List::cons(-52i64, List::<i64>::nil()))))), List::cons(List::cons(-28i64, List::cons(20i64, List::cons(-34i64, List::cons(-71i64, List::cons(-14i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(49i64, List::cons(-2i64, List::cons(37i64, List::cons(2i64, List::cons(17i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-12i64, List::cons(-4i64, List::cons(27i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(-59i64, List::cons(-75i64, List::cons(-51i64, List::cons(-4i64, List::<i64>::nil()))))), List::cons(List::cons(-100i64, List::cons(-79i64, List::cons(-113i64, List::cons(-105i64, List::cons(-69i64, List::<i64>::nil()))))), List::cons(List::cons(-82i64, List::cons(-88i64, List::cons(-77i64, List::cons(-24i64, List::cons(28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-47i64, List::cons(-22i64, List::cons(-3i64, List::cons(-19i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(-23i64, List::cons(-13i64, List::cons(21i64, List::cons(-34i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(36i64, List::cons(39i64, List::cons(-25i64, List::cons(-21i64, List::cons(-47i64, List::<i64>::nil()))))), List::cons(List::cons(-6i64, List::cons(-16i64, List::cons(12i64, List::cons(25i64, List::cons(37i64, List::<i64>::nil()))))), List::cons(List::cons(-45i64, List::cons(-25i64, List::cons(35i64, List::cons(24i64, List::cons(6i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-67i64, List::cons(-6i64, List::cons(-78i64, List::cons(-42i64, List::cons(46i64, List::<i64>::nil()))))), List::cons(List::cons(25i64, List::cons(15i64, List::cons(-60i64, List::cons(12i64, List::cons(61i64, List::<i64>::nil()))))), List::cons(List::cons(40i64, List::cons(1i64, List::cons(-30i64, List::cons(36i64, List::cons(3i64, List::<i64>::nil()))))), List::cons(List::cons(68i64, List::cons(-94i64, List::cons(-25i64, List::cons(-41i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(-28i64, List::cons(-103i64, List::cons(-118i64, List::cons(-33i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-6i64, List::cons(33i64, List::cons(49i64, List::cons(11i64, List::cons(-51i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(-18i64, List::cons(33i64, List::cons(116i64, List::cons(-31i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(-45i64, List::cons(40i64, List::cons(84i64, List::cons(6i64, List::<i64>::nil()))))), List::cons(List::cons(-43i64, List::cons(-1i64, List::cons(37i64, List::cons(127i64, List::cons(20i64, List::<i64>::nil()))))), List::cons(List::cons(-37i64, List::cons(-38i64, List::cons(1i64, List::cons(58i64, List::cons(3i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(29i64, List::cons(-5i64, List::cons(-29i64, List::cons(-19i64, List::cons(-24i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(54i64, List::cons(-7i64, List::cons(-5i64, List::cons(-50i64, List::<i64>::nil()))))), List::cons(List::cons(-24i64, List::cons(-8i64, List::cons(-55i64, List::cons(-35i64, List::cons(-102i64, List::<i64>::nil()))))), List::cons(List::cons(-32i64, List::cons(-29i64, List::cons(-26i64, List::cons(42i64, List::cons(-43i64, List::<i64>::nil()))))), List::cons(List::cons(-64i64, List::cons(-41i64, List::cons(-42i64, List::cons(28i64, List::cons(5i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(66i64, List::cons(30i64, List::cons(-10i64, List::cons(-15i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(38i64, List::cons(46i64, List::cons(-55i64, List::cons(33i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(-44i64, List::cons(-34i64, List::cons(6i64, List::cons(-46i64, List::<i64>::nil()))))), List::cons(List::cons(9i64, List::cons(-81i64, List::cons(-72i64, List::cons(6i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(-59i64, List::cons(-14i64, List::cons(-19i64, List::cons(-74i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(11i64, List::cons(-50i64, List::cons(-27i64, List::cons(-27i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(14i64, List::cons(23i64, List::cons(-40i64, List::cons(-42i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(-27i64, List::cons(-76i64, List::cons(-8i64, List::cons(48i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-33i64, List::cons(-41i64, List::cons(-4i64, List::cons(105i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(-21i64, List::cons(-4i64, List::cons(7i64, List::cons(39i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(25i64, List::cons(-1i64, List::cons(-87i64, List::cons(-57i64, List::cons(-36i64, List::<i64>::nil()))))), List::cons(List::cons(32i64, List::cons(8i64, List::cons(-15i64, List::cons(-78i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-30i64, List::cons(-21i64, List::cons(-59i64, List::cons(-42i64, List::<i64>::nil()))))), List::cons(List::cons(3i64, List::cons(-37i64, List::cons(-40i64, List::cons(-40i64, List::cons(33i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(-51i64, List::cons(-29i64, List::cons(18i64, List::cons(52i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-57i64, List::cons(-63i64, List::cons(-99i64, List::cons(-50i64, List::cons(69i64, List::<i64>::nil()))))), List::cons(List::cons(-27i64, List::cons(-4i64, List::cons(-15i64, List::cons(-18i64, List::cons(82i64, List::<i64>::nil()))))), List::cons(List::cons(-11i64, List::cons(45i64, List::cons(3i64, List::cons(20i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(82i64, List::cons(41i64, List::cons(45i64, List::cons(103i64, List::<i64>::nil()))))), List::cons(List::cons(53i64, List::cons(20i64, List::cons(27i64, List::cons(-24i64, List::cons(5i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(27i64, List::cons(-16i64, List::cons(26i64, List::cons(9i64, List::cons(12i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(61i64, List::cons(-4i64, List::cons(-41i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(12i64, List::cons(-1i64, List::cons(-1i64, List::cons(-53i64, List::<i64>::nil()))))), List::cons(List::cons(22i64, List::cons(-61i64, List::cons(-35i64, List::cons(49i64, List::cons(-51i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(-91i64, List::cons(-60i64, List::cons(-47i64, List::cons(1i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(20i64, List::cons(25i64, List::cons(-12i64, List::cons(-5i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(35i64, List::cons(49i64, List::cons(-52i64, List::cons(-31i64, List::cons(-23i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-41i64, List::cons(8i64, List::cons(9i64, List::cons(-10i64, List::<i64>::nil()))))), List::cons(List::cons(-68i64, List::cons(9i64, List::cons(44i64, List::cons(38i64, List::cons(-16i64, List::<i64>::nil()))))), List::cons(List::cons(12i64, List::cons(87i64, List::cons(33i64, List::cons(50i64, List::cons(108i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(6i64, List::cons(-22i64, List::cons(-29i64, List::cons(-45i64, List::cons(-16i64, List::<i64>::nil()))))), List::cons(List::cons(22i64, List::cons(-49i64, List::cons(-2i64, List::cons(5i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(-75i64, List::cons(-32i64, List::cons(-24i64, List::cons(19i64, List::<i64>::nil()))))), List::cons(List::cons(58i64, List::cons(-7i64, List::cons(17i64, List::cons(25i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(40i64, List::cons(15i64, List::cons(36i64, List::cons(53i64, List::cons(-1i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-28i64, List::cons(-56i64, List::cons(-59i64, List::cons(-65i64, List::cons(-9i64, List::<i64>::nil()))))), List::cons(List::cons(-34i64, List::cons(-51i64, List::cons(-25i64, List::cons(-17i64, List::cons(6i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(-8i64, List::cons(-20i64, List::cons(7i64, List::cons(21i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(25i64, List::cons(54i64, List::cons(12i64, List::cons(-75i64, List::<i64>::nil()))))), List::cons(List::cons(46i64, List::cons(74i64, List::cons(103i64, List::cons(-61i64, List::cons(-127i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(0i64, List::cons(-16i64, List::cons(-37i64, List::cons(-39i64, List::cons(40i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(-13i64, List::cons(-14i64, List::cons(23i64, List::cons(-4i64, List::<i64>::nil()))))), List::cons(List::cons(19i64, List::cons(-8i64, List::cons(28i64, List::cons(9i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(8i64, List::cons(-17i64, List::cons(-23i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(-78i64, List::cons(-45i64, List::cons(-82i64, List::cons(-34i64, List::cons(29i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-2i64, List::cons(-61i64, List::cons(-72i64, List::cons(-30i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-65i64, List::cons(-42i64, List::cons(-31i64, List::cons(1i64, List::cons(3i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(84i64, List::cons(10i64, List::cons(-22i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(62i64, List::cons(4i64, List::cons(-44i64, List::cons(-65i64, List::cons(-36i64, List::<i64>::nil()))))), List::cons(List::cons(-52i64, List::cons(-16i64, List::cons(-80i64, List::cons(-53i64, List::cons(19i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-16i64, List::cons(-6i64, List::cons(-55i64, List::cons(2i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(-55i64, List::cons(-29i64, List::cons(-54i64, List::cons(-36i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(55i64, List::cons(69i64, List::cons(19i64, List::cons(-11i64, List::cons(-33i64, List::<i64>::nil()))))), List::cons(List::cons(35i64, List::cons(15i64, List::cons(-16i64, List::cons(-62i64, List::cons(-38i64, List::<i64>::nil()))))), List::cons(List::cons(-62i64, List::cons(-42i64, List::cons(-52i64, List::cons(-89i64, List::cons(-37i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-1i64, List::cons(-11i64, List::cons(-3i64, List::cons(-52i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(10i64, List::cons(37i64, List::cons(-24i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(44i64, List::cons(-1i64, List::cons(-39i64, List::cons(1i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(-11i64, List::cons(-21i64, List::cons(-32i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(-32i64, List::cons(-7i64, List::cons(11i64, List::cons(-25i64, List::cons(21i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-30i64, List::cons(-76i64, List::cons(-57i64, List::cons(-39i64, List::cons(38i64, List::<i64>::nil()))))), List::cons(List::cons(0i64, List::cons(-55i64, List::cons(-46i64, List::cons(-29i64, List::cons(-30i64, List::<i64>::nil()))))), List::cons(List::cons(-29i64, List::cons(-24i64, List::cons(-26i64, List::cons(-8i64, List::cons(-9i64, List::<i64>::nil()))))), List::cons(List::cons(6i64, List::cons(62i64, List::cons(66i64, List::cons(0i64, List::cons(-38i64, List::<i64>::nil()))))), List::cons(List::cons(76i64, List::cons(72i64, List::cons(28i64, List::cons(-82i64, List::cons(-26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-65i64, List::cons(38i64, List::cons(62i64, List::cons(-48i64, List::cons(-17i64, List::<i64>::nil()))))), List::cons(List::cons(-46i64, List::cons(-13i64, List::cons(-34i64, List::cons(-21i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(-16i64, List::cons(20i64, List::cons(-23i64, List::cons(-43i64, List::<i64>::nil()))))), List::cons(List::cons(26i64, List::cons(7i64, List::cons(-8i64, List::cons(30i64, List::cons(6i64, List::<i64>::nil()))))), List::cons(List::cons(64i64, List::cons(37i64, List::cons(-46i64, List::cons(69i64, List::cons(41i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-42i64, List::cons(-1i64, List::cons(-28i64, List::cons(9i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(4i64, List::cons(-27i64, List::cons(11i64, List::cons(23i64, List::cons(-68i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(-1i64, List::cons(-6i64, List::cons(-10i64, List::cons(24i64, List::<i64>::nil()))))), List::cons(List::cons(-32i64, List::cons(-18i64, List::cons(-21i64, List::cons(2i64, List::cons(34i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(-75i64, List::cons(24i64, List::cons(25i64, List::cons(14i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(55i64, List::cons(77i64, List::cons(11i64, List::cons(-46i64, List::cons(6i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(21i64, List::cons(8i64, List::cons(-32i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(9i64, List::cons(17i64, List::cons(34i64, List::cons(-28i64, List::cons(-64i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(16i64, List::cons(53i64, List::cons(4i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(6i64, List::cons(-41i64, List::cons(-61i64, List::cons(-47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-23i64, List::cons(-22i64, List::cons(7i64, List::cons(-54i64, List::cons(-84i64, List::<i64>::nil()))))), List::cons(List::cons(-71i64, List::cons(-56i64, List::cons(-34i64, List::cons(-6i64, List::cons(-42i64, List::<i64>::nil()))))), List::cons(List::cons(-40i64, List::cons(-28i64, List::cons(27i64, List::cons(11i64, List::cons(45i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(-11i64, List::cons(30i64, List::cons(16i64, List::cons(107i64, List::<i64>::nil()))))), List::cons(List::cons(10i64, List::cons(7i64, List::cons(35i64, List::cons(111i64, List::cons(127i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-2i64, List::cons(7i64, List::cons(7i64, List::cons(-7i64, List::cons(-34i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(26i64, List::cons(16i64, List::cons(-24i64, List::cons(8i64, List::<i64>::nil()))))), List::cons(List::cons(-29i64, List::cons(22i64, List::cons(4i64, List::cons(10i64, List::cons(66i64, List::<i64>::nil()))))), List::cons(List::cons(0i64, List::cons(-23i64, List::cons(-14i64, List::cons(-17i64, List::cons(25i64, List::<i64>::nil()))))), List::cons(List::cons(3i64, List::cons(11i64, List::cons(-43i64, List::cons(-3i64, List::cons(-14i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(47i64, List::cons(14i64, List::cons(-27i64, List::cons(-3i64, List::cons(13i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(15i64, List::cons(27i64, List::cons(-36i64, List::cons(7i64, List::<i64>::nil()))))), List::cons(List::cons(6i64, List::cons(20i64, List::cons(33i64, List::cons(-11i64, List::cons(33i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(-25i64, List::cons(12i64, List::cons(10i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(-4i64, List::cons(8i64, List::cons(0i64, List::cons(-37i64, List::cons(-100i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(38i64, List::cons(-19i64, List::cons(52i64, List::cons(57i64, List::cons(-2i64, List::<i64>::nil()))))), List::cons(List::cons(24i64, List::cons(9i64, List::cons(5i64, List::cons(4i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-4i64, List::cons(-27i64, List::cons(-36i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(14i64, List::cons(-37i64, List::cons(-33i64, List::cons(-34i64, List::cons(-34i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(24i64, List::cons(-16i64, List::cons(-20i64, List::cons(-28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(57i64, List::cons(57i64, List::cons(19i64, List::cons(-69i64, List::cons(-43i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(12i64, List::cons(29i64, List::cons(-44i64, List::cons(-67i64, List::<i64>::nil()))))), List::cons(List::cons(0i64, List::cons(-25i64, List::cons(-19i64, List::cons(-27i64, List::cons(-57i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(4i64, List::cons(0i64, List::cons(-36i64, List::cons(-58i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(-11i64, List::cons(-57i64, List::cons(-33i64, List::cons(7i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(17i64, List::cons(52i64, List::cons(-53i64, List::cons(-75i64, List::cons(-43i64, List::<i64>::nil()))))), List::cons(List::cons(90i64, List::cons(84i64, List::cons(-18i64, List::cons(21i64, List::cons(-24i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(-35i64, List::cons(-48i64, List::cons(-58i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(-92i64, List::cons(-56i64, List::cons(-23i64, List::cons(-59i64, List::cons(-113i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(17i64, List::cons(-72i64, List::cons(-84i64, List::cons(-105i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(41i64, List::cons(14i64, List::cons(76i64, List::cons(67i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(-110i64, List::cons(31i64, List::cons(37i64, List::cons(65i64, List::<i64>::nil()))))), List::cons(List::cons(66i64, List::cons(-76i64, List::cons(-42i64, List::cons(1i64, List::cons(21i64, List::<i64>::nil()))))), List::cons(List::cons(16i64, List::cons(-39i64, List::cons(14i64, List::cons(-77i64, List::cons(-55i64, List::<i64>::nil()))))), List::cons(List::cons(53i64, List::cons(-4i64, List::cons(3i64, List::cons(-91i64, List::cons(31i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-2i64, List::cons(-37i64, List::cons(21i64, List::cons(6i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-34i64, List::cons(20i64, List::cons(34i64, List::cons(-2i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(102i64, List::cons(16i64, List::cons(-63i64, List::cons(-3i64, List::cons(49i64, List::<i64>::nil()))))), List::cons(List::cons(71i64, List::cons(-39i64, List::cons(-88i64, List::cons(-22i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-17i64, List::cons(-17i64, List::cons(8i64, List::cons(1i64, List::cons(-83i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(115i64, List::cons(3i64, List::cons(-105i64, List::cons(-91i64, List::cons(22i64, List::<i64>::nil()))))), List::cons(List::cons(50i64, List::cons(-66i64, List::cons(-127i64, List::cons(-82i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(-99i64, List::cons(-61i64, List::cons(-91i64, List::cons(-62i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(-84i64, List::cons(-60i64, List::cons(-64i64, List::cons(-25i64, List::cons(-65i64, List::<i64>::nil()))))), List::cons(List::cons(21i64, List::cons(26i64, List::cons(-9i64, List::cons(7i64, List::cons(82i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(24i64, List::cons(7i64, List::cons(-48i64, List::cons(1i64, List::cons(-74i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-32i64, List::cons(-65i64, List::cons(-88i64, List::cons(4i64, List::<i64>::nil()))))), List::cons(List::cons(-14i64, List::cons(-37i64, List::cons(-25i64, List::cons(13i64, List::cons(-65i64, List::<i64>::nil()))))), List::cons(List::cons(-7i64, List::cons(19i64, List::cons(-44i64, List::cons(30i64, List::cons(-61i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(27i64, List::cons(13i64, List::cons(36i64, List::cons(97i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(3i64, List::cons(-78i64, List::cons(-4i64, List::cons(-6i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(-97i64, List::cons(-20i64, List::cons(-15i64, List::cons(-78i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-28i64, List::cons(42i64, List::cons(-26i64, List::cons(-19i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(-8i64, List::cons(6i64, List::cons(21i64, List::cons(-20i64, List::cons(-59i64, List::<i64>::nil()))))), List::cons(List::cons(-19i64, List::cons(-15i64, List::cons(-18i64, List::cons(13i64, List::cons(107i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-89i64, List::cons(-2i64, List::cons(68i64, List::cons(-79i64, List::cons(-1i64, List::<i64>::nil()))))), List::cons(List::cons(-7i64, List::cons(86i64, List::cons(15i64, List::cons(-29i64, List::cons(23i64, List::<i64>::nil()))))), List::cons(List::cons(111i64, List::cons(69i64, List::cons(-49i64, List::cons(-31i64, List::cons(-57i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(-98i64, List::cons(-33i64, List::cons(14i64, List::cons(-90i64, List::<i64>::nil()))))), List::cons(List::cons(-98i64, List::cons(-51i64, List::cons(-48i64, List::cons(79i64, List::cons(86i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(33i64, List::cons(100i64, List::cons(-29i64, List::cons(11i64, List::cons(36i64, List::<i64>::nil()))))), List::cons(List::cons(114i64, List::cons(60i64, List::cons(-4i64, List::cons(5i64, List::cons(45i64, List::<i64>::nil()))))), List::cons(List::cons(104i64, List::cons(-43i64, List::cons(-117i64, List::cons(-32i64, List::cons(27i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(-83i64, List::cons(-51i64, List::cons(-67i64, List::cons(-34i64, List::<i64>::nil()))))), List::cons(List::cons(-40i64, List::cons(8i64, List::cons(-11i64, List::cons(-45i64, List::cons(-93i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(21i64, List::cons(-9i64, List::cons(-47i64, List::cons(-44i64, List::cons(-40i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(36i64, List::cons(-40i64, List::cons(-50i64, List::cons(13i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(1i64, List::cons(46i64, List::cons(127i64, List::cons(45i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(65i64, List::cons(61i64, List::cons(71i64, List::cons(26i64, List::<i64>::nil()))))), List::cons(List::cons(23i64, List::cons(18i64, List::cons(59i64, List::cons(36i64, List::cons(-11i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-21i64, List::cons(-13i64, List::cons(-28i64, List::cons(-59i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(-14i64, List::cons(2i64, List::cons(53i64, List::cons(-45i64, List::<i64>::nil()))))), List::cons(List::cons(15i64, List::cons(7i64, List::cons(73i64, List::cons(34i64, List::cons(-4i64, List::<i64>::nil()))))), List::cons(List::cons(45i64, List::cons(-40i64, List::cons(35i64, List::cons(-26i64, List::cons(-38i64, List::<i64>::nil()))))), List::cons(List::cons(1i64, List::cons(-26i64, List::cons(7i64, List::cons(-30i64, List::cons(-47i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(2i64, List::cons(-4i64, List::cons(-8i64, List::cons(-33i64, List::cons(-50i64, List::<i64>::nil()))))), List::cons(List::cons(27i64, List::cons(21i64, List::cons(9i64, List::cons(-16i64, List::cons(-68i64, List::<i64>::nil()))))), List::cons(List::cons(21i64, List::cons(29i64, List::cons(-27i64, List::cons(-46i64, List::cons(-23i64, List::<i64>::nil()))))), List::cons(List::cons(19i64, List::cons(-66i64, List::cons(-73i64, List::cons(-31i64, List::cons(17i64, List::<i64>::nil()))))), List::cons(List::cons(13i64, List::cons(11i64, List::cons(-38i64, List::cons(-38i64, List::cons(-58i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(5i64, List::cons(20i64, List::cons(22i64, List::cons(20i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(1i64, List::cons(-8i64, List::cons(4i64, List::cons(-38i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(1i64, List::cons(-29i64, List::cons(-60i64, List::cons(-51i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(11i64, List::cons(-11i64, List::cons(30i64, List::cons(18i64, List::cons(-16i64, List::<i64>::nil()))))), List::cons(List::cons(21i64, List::cons(12i64, List::cons(23i64, List::cons(2i64, List::cons(-26i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(3i64, List::cons(30i64, List::cons(26i64, List::cons(-41i64, List::cons(-17i64, List::<i64>::nil()))))), List::cons(List::cons(33i64, List::cons(11i64, List::cons(-20i64, List::cons(-36i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(-46i64, List::cons(-19i64, List::cons(-5i64, List::cons(-21i64, List::<i64>::nil()))))), List::cons(List::cons(-16i64, List::cons(-31i64, List::cons(-24i64, List::cons(26i64, List::cons(19i64, List::<i64>::nil()))))), List::cons(List::cons(3i64, List::cons(-30i64, List::cons(-9i64, List::cons(30i64, List::cons(6i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(2i64, List::cons(27i64, List::cons(27i64, List::cons(-15i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(26i64, List::cons(17i64, List::cons(11i64, List::cons(-19i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(-3i64, List::cons(-27i64, List::cons(-20i64, List::cons(37i64, List::cons(-28i64, List::<i64>::nil()))))), List::cons(List::cons(35i64, List::cons(-23i64, List::cons(-64i64, List::cons(-44i64, List::cons(33i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-36i64, List::cons(-53i64, List::cons(-32i64, List::cons(19i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(1i64, List::cons(7i64, List::cons(-47i64, List::cons(-44i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(-35i64, List::cons(-44i64, List::cons(-72i64, List::cons(-53i64, List::cons(7i64, List::<i64>::nil()))))), List::cons(List::cons(-70i64, List::cons(-75i64, List::cons(-80i64, List::cons(16i64, List::cons(46i64, List::<i64>::nil()))))), List::cons(List::cons(-38i64, List::cons(-56i64, List::cons(-49i64, List::cons(65i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(-27i64, List::cons(10i64, List::cons(74i64, List::cons(81i64, List::cons(-57i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(24i64, List::cons(-6i64, List::cons(-44i64, List::cons(-45i64, List::cons(-57i64, List::<i64>::nil()))))), List::cons(List::cons(22i64, List::cons(52i64, List::cons(16i64, List::cons(28i64, List::cons(27i64, List::<i64>::nil()))))), List::cons(List::cons(35i64, List::cons(7i64, List::cons(-20i64, List::cons(38i64, List::cons(36i64, List::<i64>::nil()))))), List::cons(List::cons(-28i64, List::cons(-47i64, List::cons(-11i64, List::cons(23i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(33i64, List::cons(-18i64, List::cons(-21i64, List::cons(-7i64, List::cons(-20i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(72i64, List::cons(20i64, List::cons(27i64, List::cons(-16i64, List::cons(-10i64, List::<i64>::nil()))))), List::cons(List::cons(-13i64, List::cons(-8i64, List::cons(-39i64, List::cons(14i64, List::cons(-11i64, List::<i64>::nil()))))), List::cons(List::cons(-81i64, List::cons(-12i64, List::cons(-33i64, List::cons(23i64, List::cons(-6i64, List::<i64>::nil()))))), List::cons(List::cons(34i64, List::cons(-36i64, List::cons(-47i64, List::cons(-48i64, List::cons(-94i64, List::<i64>::nil()))))), List::cons(List::cons(107i64, List::cons(-14i64, List::cons(-72i64, List::cons(-14i64, List::cons(-44i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-20i64, List::cons(16i64, List::cons(30i64, List::cons(36i64, List::cons(79i64, List::<i64>::nil()))))), List::cons(List::cons(-55i64, List::cons(-78i64, List::cons(-52i64, List::cons(-26i64, List::cons(-2i64, List::<i64>::nil()))))), List::cons(List::cons(19i64, List::cons(-25i64, List::cons(-9i64, List::cons(57i64, List::cons(28i64, List::<i64>::nil()))))), List::cons(List::cons(61i64, List::cons(18i64, List::cons(10i64, List::cons(49i64, List::cons(34i64, List::<i64>::nil()))))), List::cons(List::cons(90i64, List::cons(11i64, List::cons(3i64, List::cons(94i64, List::cons(74i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-26i64, List::cons(46i64, List::cons(27i64, List::cons(71i64, List::cons(75i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(-21i64, List::cons(-3i64, List::cons(-61i64, List::cons(-66i64, List::<i64>::nil()))))), List::cons(List::cons(-62i64, List::cons(-37i64, List::cons(6i64, List::cons(48i64, List::cons(56i64, List::<i64>::nil()))))), List::cons(List::cons(-12i64, List::cons(-35i64, List::cons(-20i64, List::cons(-15i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-11i64, List::cons(-47i64, List::cons(-71i64, List::cons(-92i64, List::cons(-62i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-33i64, List::cons(14i64, List::cons(0i64, List::cons(-31i64, List::cons(-30i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(-8i64, List::cons(-33i64, List::cons(2i64, List::cons(15i64, List::<i64>::nil()))))), List::cons(List::cons(-48i64, List::cons(-61i64, List::cons(-64i64, List::cons(-27i64, List::cons(41i64, List::<i64>::nil()))))), List::cons(List::cons(7i64, List::cons(-26i64, List::cons(-95i64, List::cons(-33i64, List::cons(83i64, List::<i64>::nil()))))), List::cons(List::cons(62i64, List::cons(-6i64, List::cons(-85i64, List::cons(-5i64, List::cons(40i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-100i64, List::cons(-6i64, List::cons(-16i64, List::cons(-56i64, List::cons(-23i64, List::<i64>::nil()))))), List::cons(List::cons(25i64, List::cons(-16i64, List::cons(-37i64, List::cons(1i64, List::cons(29i64, List::<i64>::nil()))))), List::cons(List::cons(14i64, List::cons(64i64, List::cons(-68i64, List::cons(-50i64, List::cons(-8i64, List::<i64>::nil()))))), List::cons(List::cons(-72i64, List::cons(30i64, List::cons(19i64, List::cons(-38i64, List::cons(60i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(16i64, List::cons(-73i64, List::cons(-34i64, List::cons(63i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-63i64, List::cons(-28i64, List::cons(-9i64, List::cons(-37i64, List::cons(-34i64, List::<i64>::nil()))))), List::cons(List::cons(18i64, List::cons(-54i64, List::cons(-22i64, List::cons(33i64, List::cons(10i64, List::<i64>::nil()))))), List::cons(List::cons(1i64, List::cons(88i64, List::cons(19i64, List::cons(-79i64, List::cons(2i64, List::<i64>::nil()))))), List::cons(List::cons(-59i64, List::cons(67i64, List::cons(23i64, List::cons(0i64, List::cons(21i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(-49i64, List::cons(-51i64, List::cons(-62i64, List::cons(50i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-63i64, List::cons(-59i64, List::cons(1i64, List::cons(-47i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(8i64, List::cons(-19i64, List::cons(4i64, List::cons(-42i64, List::cons(-14i64, List::<i64>::nil()))))), List::cons(List::cons(72i64, List::cons(33i64, List::cons(28i64, List::cons(-21i64, List::cons(-36i64, List::<i64>::nil()))))), List::cons(List::cons(0i64, List::cons(99i64, List::cons(32i64, List::cons(-16i64, List::cons(7i64, List::<i64>::nil()))))), List::cons(List::cons(27i64, List::cons(127i64, List::cons(18i64, List::cons(-57i64, List::cons(28i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(39i64, List::cons(52i64, List::cons(80i64, List::cons(64i64, List::cons(47i64, List::<i64>::nil()))))), List::cons(List::cons(-39i64, List::cons(-43i64, List::cons(-74i64, List::cons(-55i64, List::cons(-78i64, List::<i64>::nil()))))), List::cons(List::cons(-65i64, List::cons(-33i64, List::cons(-14i64, List::cons(-17i64, List::cons(-10i64, List::<i64>::nil()))))), List::cons(List::cons(-33i64, List::cons(-31i64, List::cons(-67i64, List::cons(-22i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(28i64, List::cons(13i64, List::cons(-83i64, List::cons(-53i64, List::cons(-12i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::cons(List::cons(List::cons(List::cons(-78i64, List::cons(-8i64, List::cons(10i64, List::cons(-43i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-93i64, List::cons(42i64, List::cons(64i64, List::cons(-7i64, List::cons(-58i64, List::<i64>::nil()))))), List::cons(List::cons(-38i64, List::cons(51i64, List::cons(51i64, List::cons(-8i64, List::cons(-18i64, List::<i64>::nil()))))), List::cons(List::cons(44i64, List::cons(52i64, List::cons(-17i64, List::cons(-57i64, List::cons(-33i64, List::<i64>::nil()))))), List::cons(List::cons(30i64, List::cons(19i64, List::cons(7i64, List::cons(-14i64, List::cons(-20i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-47i64, List::cons(88i64, List::cons(28i64, List::cons(-15i64, List::cons(-60i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(110i64, List::cons(21i64, List::cons(-26i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(32i64, List::cons(91i64, List::cons(-12i64, List::cons(-51i64, List::cons(-26i64, List::<i64>::nil()))))), List::cons(List::cons(24i64, List::cons(52i64, List::cons(-5i64, List::cons(-77i64, List::cons(-12i64, List::<i64>::nil()))))), List::cons(List::cons(41i64, List::cons(-18i64, List::cons(-69i64, List::cons(-49i64, List::cons(-19i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-24i64, List::cons(4i64, List::cons(9i64, List::cons(-53i64, List::cons(5i64, List::<i64>::nil()))))), List::cons(List::cons(15i64, List::cons(-32i64, List::cons(-54i64, List::cons(-15i64, List::cons(35i64, List::<i64>::nil()))))), List::cons(List::cons(-72i64, List::cons(-52i64, List::cons(-76i64, List::cons(-37i64, List::cons(32i64, List::<i64>::nil()))))), List::cons(List::cons(-58i64, List::cons(-54i64, List::cons(-36i64, List::cons(-36i64, List::cons(-56i64, List::<i64>::nil()))))), List::cons(List::cons(-90i64, List::cons(-27i64, List::cons(-17i64, List::cons(2i64, List::cons(-35i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-97i64, List::cons(14i64, List::cons(19i64, List::cons(15i64, List::cons(-40i64, List::<i64>::nil()))))), List::cons(List::cons(-24i64, List::cons(35i64, List::cons(30i64, List::cons(-70i64, List::cons(-29i64, List::<i64>::nil()))))), List::cons(List::cons(-9i64, List::cons(89i64, List::cons(23i64, List::cons(-70i64, List::cons(-52i64, List::<i64>::nil()))))), List::cons(List::cons(-5i64, List::cons(74i64, List::cons(0i64, List::cons(-82i64, List::cons(-25i64, List::<i64>::nil()))))), List::cons(List::cons(86i64, List::cons(4i64, List::cons(-31i64, List::cons(-70i64, List::cons(-5i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-102i64, List::cons(-123i64, List::cons(-10i64, List::cons(-9i64, List::cons(-47i64, List::<i64>::nil()))))), List::cons(List::cons(-83i64, List::cons(-43i64, List::cons(18i64, List::cons(2i64, List::cons(-62i64, List::<i64>::nil()))))), List::cons(List::cons(-15i64, List::cons(10i64, List::cons(15i64, List::cons(-26i64, List::cons(-22i64, List::<i64>::nil()))))), List::cons(List::cons(-42i64, List::cons(13i64, List::cons(12i64, List::cons(-38i64, List::cons(-6i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(10i64, List::cons(-33i64, List::cons(4i64, List::cons(-54i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-67i64, List::cons(-92i64, List::cons(-93i64, List::cons(-29i64, List::cons(4i64, List::<i64>::nil()))))), List::cons(List::cons(-25i64, List::cons(-73i64, List::cons(-8i64, List::cons(-46i64, List::cons(3i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(13i64, List::cons(-4i64, List::cons(8i64, List::cons(41i64, List::<i64>::nil()))))), List::cons(List::cons(-51i64, List::cons(-3i64, List::cons(-33i64, List::cons(33i64, List::cons(-20i64, List::<i64>::nil()))))), List::cons(List::cons(-74i64, List::cons(-19i64, List::cons(-33i64, List::cons(-30i64, List::cons(-42i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-35i64, List::cons(-67i64, List::cons(-71i64, List::cons(-26i64, List::cons(-39i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(-90i64, List::cons(-4i64, List::cons(10i64, List::cons(-7i64, List::<i64>::nil()))))), List::cons(List::cons(29i64, List::cons(-60i64, List::cons(13i64, List::cons(42i64, List::cons(27i64, List::<i64>::nil()))))), List::cons(List::cons(-55i64, List::cons(43i64, List::cons(49i64, List::cons(39i64, List::cons(3i64, List::<i64>::nil()))))), List::cons(List::cons(-48i64, List::cons(107i64, List::cons(60i64, List::cons(28i64, List::cons(-1i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::cons(List::cons(List::cons(-43i64, List::cons(2i64, List::cons(19i64, List::cons(18i64, List::cons(20i64, List::<i64>::nil()))))), List::cons(List::cons(-91i64, List::cons(-73i64, List::cons(4i64, List::cons(39i64, List::cons(58i64, List::<i64>::nil()))))), List::cons(List::cons(-127i64, List::cons(20i64, List::cons(-19i64, List::cons(-41i64, List::cons(-28i64, List::<i64>::nil()))))), List::cons(List::cons(-30i64, List::cons(-2i64, List::cons(-1i64, List::cons(-61i64, List::cons(-28i64, List::<i64>::nil()))))), List::cons(List::cons(-61i64, List::cons(15i64, List::cons(-41i64, List::cons(4i64, List::cons(-33i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil())))))))), List::<List<List<List<i64>>>>::nil()))))))))))))))))
}

pub fn f50() -> List<i64> {
    List::cons(-6i64, List::cons(-9i64, List::cons(-10i64, List::cons(-17i64, List::cons(-15i64, List::cons(-17i64, List::cons(-9i64, List::cons(-19i64, List::cons(-17i64, List::cons(-20i64, List::cons(-7i64, List::cons(1i64, List::cons(-1i64, List::cons(-25i64, List::cons(-16i64, List::cons(-3i64, List::<i64>::nil()))))))))))))))))
}

pub fn f51() -> List<i64> {
    List::cons(5689854i64, List::cons(5191876i64, List::cons(6405123i64, List::cons(5135996i64, List::cons(5220704i64, List::cons(5631530i64, List::cons(6183396i64, List::cons(4445988i64, List::cons(6704696i64, List::cons(5675925i64, List::cons(4923214i64, List::cons(5922204i64, List::cons(3614080i64, List::cons(7108288i64, List::cons(4709198i64, List::cons(5442370i64, List::<i64>::nil()))))))))))))))))
}

pub fn f52(v0: List<List<List<i64>>>, v1: i64, v2: i64, v3: List<List<i64>>, v4: List<List<i64>>, v5: List<List<i64>>, v6: List<List<i64>>, v7: List<List<i64>>, v8: List<List<i64>>, v9: List<List<i64>>, v10: List<List<i64>>) -> R<List<List<i64>>> {
    let v11: List<i64> = f60(f61(v0.clone(), 0u64));
    let v12: List<i64> = f60(f61(v0.clone(), 1u64));
    let v13: List<i64> = f60(f61(v0.clone(), 2u64));
    let v14: List<i64> = f60(f61(v0.clone(), 3u64));
    let v15: List<i64> = f60(f61(v0.clone(), 4u64));
    let v16: List<i64> = f60(f61(v0.clone(), 5u64));
    let v17: List<i64> = f60(f61(v0.clone(), 6u64));
    let v18: List<i64> = f60(f61(v0, 7u64));
    f71(v1, 0i64, v2, f72(v18, v10, f73(f72(v17, v9, f73(f72(v16, v8, f73(f72(v15, v7, f73(f72(v14, v6, f73(f72(v13, v5, f73(f72(v12, v4, f73(f72(v11, v3, f74())?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)
}

pub fn f53(v0: List<List<List<List<i64>>>>, v1: u64) -> List<List<List<i64>>> {
    let m186 = {
        let a184 = v0;
        let a185 = v1;
        index_list(a184, a185)
    };
    match m186 {
        None => {
            List::<List<List<i64>>>::nil()
        }
        Some(v2) => {
            v2
        }
    }
}

pub fn f54(v0: List<List<List<i64>>>, v1: List<List<i64>>) -> R<List<List<List<i64>>>> {
    Ok(List::cons(f75(v1, f76(f77()))?, v0))
}

pub fn f55(v0: List<List<List<i64>>>, v1: List<List<i64>>) -> R<List<List<List<i64>>>> {
    Ok(List::cons(f78(v1)?, v0))
}

pub fn f56() -> List<List<List<List<i64>>>> {
    List::cons(List::cons(List::cons(List::cons(-1i64, List::cons(-30i64, List::cons(-63i64, List::cons(-8i64, List::cons(18i64, List::<i64>::nil()))))), List::cons(List::cons(-74i64, List::cons(-59i64, List::cons(-6i64, List::cons(96i64, List::cons(33i64, List::<i64>::nil()))))), List::cons(List::cons(-61i64, List::cons(7i64, List::cons(127i64, List::cons(69i64, List::cons(-55i64, List::<i64>::nil()))))), List::cons(List::cons(-20i64, List::cons(69i64, List::cons(74i64, List::cons(-37i64, List::cons(-76i64, List::<i64>::nil()))))), List::cons(List::cons(5i64, List::cons(28i64, List::cons(-27i64, List::cons(-59i64, List::cons(-36i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-9i64, List::cons(49i64, List::cons(112i64, List::cons(95i64, List::cons(11i64, List::<i64>::nil()))))), List::cons(List::cons(-23i64, List::cons(-62i64, List::cons(-1i64, List::cons(118i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(-34i64, List::cons(-73i64, List::cons(-36i64, List::cons(80i64, List::cons(83i64, List::<i64>::nil()))))), List::cons(List::cons(-127i64, List::cons(-86i64, List::cons(-39i64, List::cons(51i64, List::cons(74i64, List::<i64>::nil()))))), List::cons(List::cons(-85i64, List::cons(-51i64, List::cons(-15i64, List::cons(-3i64, List::cons(64i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-3i64, List::cons(14i64, List::cons(33i64, List::cons(47i64, List::cons(90i64, List::<i64>::nil()))))), List::cons(List::cons(44i64, List::cons(54i64, List::cons(50i64, List::cons(43i64, List::cons(32i64, List::<i64>::nil()))))), List::cons(List::cons(-61i64, List::cons(-10i64, List::cons(-19i64, List::cons(-23i64, List::cons(-32i64, List::<i64>::nil()))))), List::cons(List::cons(-127i64, List::cons(-93i64, List::cons(-70i64, List::cons(-81i64, List::cons(-59i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(-44i64, List::cons(-46i64, List::cons(-19i64, List::cons(-8i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-79i64, List::cons(-89i64, List::cons(-87i64, List::cons(-21i64, List::cons(-59i64, List::<i64>::nil()))))), List::cons(List::cons(-127i64, List::cons(-56i64, List::cons(-15i64, List::cons(44i64, List::cons(43i64, List::<i64>::nil()))))), List::cons(List::cons(-104i64, List::cons(-6i64, List::cons(33i64, List::cons(11i64, List::cons(61i64, List::<i64>::nil()))))), List::cons(List::cons(25i64, List::cons(99i64, List::cons(58i64, List::cons(-3i64, List::cons(48i64, List::<i64>::nil()))))), List::cons(List::cons(87i64, List::cons(94i64, List::cons(8i64, List::cons(56i64, List::cons(91i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-40i64, List::cons(-23i64, List::cons(0i64, List::cons(-42i64, List::cons(-30i64, List::<i64>::nil()))))), List::cons(List::cons(17i64, List::cons(38i64, List::cons(-29i64, List::cons(-42i64, List::cons(-104i64, List::<i64>::nil()))))), List::cons(List::cons(-11i64, List::cons(76i64, List::cons(-3i64, List::cons(-88i64, List::cons(-105i64, List::<i64>::nil()))))), List::cons(List::cons(-21i64, List::cons(26i64, List::cons(51i64, List::cons(8i64, List::cons(-2i64, List::<i64>::nil()))))), List::cons(List::cons(2i64, List::cons(46i64, List::cons(116i64, List::cons(127i64, List::cons(44i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-29i64, List::cons(-58i64, List::cons(-33i64, List::cons(9i64, List::cons(25i64, List::<i64>::nil()))))), List::cons(List::cons(32i64, List::cons(-95i64, List::cons(-127i64, List::cons(-102i64, List::cons(-67i64, List::<i64>::nil()))))), List::cons(List::cons(94i64, List::cons(60i64, List::cons(-44i64, List::cons(-60i64, List::cons(-37i64, List::<i64>::nil()))))), List::cons(List::cons(38i64, List::cons(114i64, List::cons(63i64, List::cons(22i64, List::cons(-19i64, List::<i64>::nil()))))), List::cons(List::cons(10i64, List::cons(52i64, List::cons(41i64, List::cons(81i64, List::cons(39i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(22i64, List::cons(127i64, List::cons(-49i64, List::cons(-104i64, List::cons(-48i64, List::<i64>::nil()))))), List::cons(List::cons(83i64, List::cons(111i64, List::cons(-93i64, List::cons(-97i64, List::cons(-56i64, List::<i64>::nil()))))), List::cons(List::cons(94i64, List::cons(68i64, List::cons(-104i64, List::cons(-69i64, List::cons(-20i64, List::<i64>::nil()))))), List::cons(List::cons(63i64, List::cons(26i64, List::cons(-39i64, List::cons(-80i64, List::cons(-35i64, List::<i64>::nil()))))), List::cons(List::cons(79i64, List::cons(42i64, List::cons(16i64, List::cons(30i64, List::cons(-10i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::cons(List::cons(List::cons(List::cons(-5i64, List::cons(-30i64, List::cons(21i64, List::cons(52i64, List::cons(76i64, List::<i64>::nil()))))), List::cons(List::cons(37i64, List::cons(84i64, List::cons(44i64, List::cons(71i64, List::cons(127i64, List::<i64>::nil()))))), List::cons(List::cons(-26i64, List::cons(44i64, List::cons(30i64, List::cons(11i64, List::cons(30i64, List::<i64>::nil()))))), List::cons(List::cons(6i64, List::cons(-31i64, List::cons(-27i64, List::cons(-44i64, List::cons(-112i64, List::<i64>::nil()))))), List::cons(List::cons(-8i64, List::cons(-43i64, List::cons(-96i64, List::cons(-64i64, List::cons(-43i64, List::<i64>::nil()))))), List::<List<i64>>::nil()))))), List::<List<List<i64>>>::nil()), List::<List<List<List<i64>>>>::nil()))))))))
}

pub fn f57() -> List<i64> {
    List::cons(-20i64, List::cons(-97i64, List::cons(12i64, List::cons(-4i64, List::cons(-12i64, List::cons(-23i64, List::cons(5i64, List::cons(-27i64, List::<i64>::nil()))))))))
}

pub fn f58() -> List<i64> {
    List::cons(9365133i64, List::cons(5217421i64, List::cons(8939750i64, List::cons(4381848i64, List::cons(6279764i64, List::cons(6739462i64, List::cons(5142130i64, List::cons(5212496i64, List::<i64>::nil()))))))))
}

pub fn f59(v0: List<i64>, v1: i64, v2: i64, v3: List<List<i64>>) -> R<List<List<i64>>> {
    let v4: List<List<i64>> = f75(v3, f76(f79()))?;
    f71(v1, 0i64, v2, f72(v0, v4, f80())?)
}

pub fn f60(v0: List<List<i64>>) -> List<i64> {
    f68(List::<i64>::nil(), v0)
}

pub fn f61(v0: List<List<List<i64>>>, v1: u64) -> List<List<i64>> {
    let m189 = {
        let a187 = v0;
        let a188 = v1;
        index_list(a187, a188)
    };
    match m189 {
        None => {
            List::<List<i64>>::nil()
        }
        Some(v2) => {
            v2
        }
    }
}

pub fn f62(v0: Fn7, p193: List<i64>, p194: List<i64>) -> R<List<i64>> {
    let m192 = (p193, p194);
    {
        let mut m192 = m192;
        loop {
            let step = {
                let (v1, v2) = m192;
                let m190 = v2;
                match m190.uncons() {
                    None => {
                        Err::<(List<i64>, List<i64>), R<List<i64>>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<i64>, List<i64>), R<List<i64>>>(({
                            let c191: Fn7 = v0.clone();
                            c191.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m192 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f63(v0: List<i64>, v1: i64) -> List<i64> {
    List::cons(v1, v0)
}

pub fn f64() -> List<i64> {
    List::cons(112i64, List::cons(4294987264i64, List::cons(74934i64, List::cons(121i64, List::cons(112i64, List::<i64>::nil())))))
}

pub fn f65(v0: Fn8, p198: (List<i64>, i64), p199: List<i64>) -> R<(List<i64>, i64)> {
    let m197 = (p198, p199);
    {
        let mut m197 = m197;
        loop {
            let step = {
                let (v1, v2) = m197;
                let m195 = v2;
                match m195.uncons() {
                    None => {
                        Err::<((List<i64>, i64), List<i64>), R<(List<i64>, i64)>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<((List<i64>, i64), List<i64>), R<(List<i64>, i64)>>(({
                            let c196: Fn8 = v0.clone();
                            c196.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m197 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f66(v0: (List<i64>, i64), v1: i64) -> R<(List<i64>, i64)> {
    let m201 = {
        let (h200, _) = v0;
        h200
    };
    match m201.uncons() {
        None => {
            Ok((List::<i64>::nil(), {
                let (_, h202) = v0;
                h202
            }))
        }
        Some((v2, v3)) => {
            Ok((v3, {
                let a207 = {
                    let (_, h203) = v0;
                    h203
                };
                let a208 = {
                    let a206 = {
                        let a204 = v1;
                        let a205 = v2;
                        int_mul(a204, a205)?
                    };
                    int_neg(a206)?
                };
                int_sub(a207, a208)?
            }))
        }
    }
}

pub fn f67(v0: Bytes, v1: u64) -> R<i64> {
    let m211 = {
        let a209 = v0;
        let a210 = v1;
        index_bytes(a209, a210)
    };
    match m211 {
        None => {
            Ok(0i64)
        }
        Some(v2) => {
            let m214 = {
                let a213 = {
                    let a212 = v2;
                    format_u8(a212)
                };
                parse_int(a213)?
            };
            match m214 {
                None => {
                    Ok(0i64)
                }
                Some(v3) => {
                    Ok(v3)
                }
            }
        }
    }
}

pub fn f68(v0: List<i64>, v1: List<List<i64>>) -> List<i64> {
    f81(Fn9::F82, v0, v1)
}

pub fn f69(v0: List<List<List<i64>>>, v1: List<List<i64>>) -> List<List<List<i64>>> {
    List::cons(v1, v0)
}

pub fn f70(v0: List<List<i64>>) -> R<List<List<i64>>> {
    f8({
        let (_, h215) = f83(Fn10::F84, ((f77(), 0i64), List::<List<i64>>::nil()), v0)?;
        h215
    })
}

pub fn f71(v0: i64, v1: i64, v2: i64, v3: List<List<i64>>) -> R<List<List<i64>>> {
    f23(Fn2::F85(v2, v0, v1), List::<List<i64>>::nil(), v3)
}

pub fn f72(v0: List<i64>, v1: List<List<i64>>, v2: List<List<i64>>) -> R<List<List<i64>>> {
    let m216 = v0;
    match m216.uncons() {
        None => {
            Ok(List::<List<i64>>::nil())
        }
        Some((v3, v4)) => {
            let m217 = v4;
            match m217.uncons() {
                None => {
                    Ok(List::<List<i64>>::nil())
                }
                Some((v5, v6)) => {
                    let m218 = v6;
                    match m218.uncons() {
                        None => {
                            Ok(List::<List<i64>>::nil())
                        }
                        Some((v7, v8)) => {
                            let m219 = v8;
                            match m219.uncons() {
                                None => {
                                    Ok(List::<List<i64>>::nil())
                                }
                                Some((v9, v10)) => {
                                    let m220 = v10;
                                    match m220.uncons() {
                                        None => {
                                            Ok(List::<List<i64>>::nil())
                                        }
                                        Some((v11, v12)) => {
                                            let m221 = v12;
                                            match m221.uncons() {
                                                None => {
                                                    Ok(List::<List<i64>>::nil())
                                                }
                                                Some((v13, v14)) => {
                                                    let m222 = v14;
                                                    match m222.uncons() {
                                                        None => {
                                                            Ok(List::<List<i64>>::nil())
                                                        }
                                                        Some((v15, v16)) => {
                                                            let m223 = v16;
                                                            match m223.uncons() {
                                                                None => {
                                                                    Ok(List::<List<i64>>::nil())
                                                                }
                                                                Some((v17, v18)) => {
                                                                    let m224 = v18;
                                                                    match m224.uncons() {
                                                                        None => {
                                                                            Ok(List::<List<i64>>::nil())
                                                                        }
                                                                        Some((v19, v20)) => {
                                                                            let m225 = v20;
                                                                            match m225.uncons() {
                                                                                None => {
                                                                                    Ok(List::<List<i64>>::nil())
                                                                                }
                                                                                Some((v21, v22)) => {
                                                                                    let m226 = v22;
                                                                                    match m226.uncons() {
                                                                                        None => {
                                                                                            Ok(List::<List<i64>>::nil())
                                                                                        }
                                                                                        Some((v23, v24)) => {
                                                                                            let m227 = v24;
                                                                                            match m227.uncons() {
                                                                                                None => {
                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                }
                                                                                                Some((v25, v26)) => {
                                                                                                    let m228 = v26;
                                                                                                    match m228.uncons() {
                                                                                                        None => {
                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                        }
                                                                                                        Some((v27, v28)) => {
                                                                                                            let m229 = v28;
                                                                                                            match m229.uncons() {
                                                                                                                None => {
                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                }
                                                                                                                Some((v29, v30)) => {
                                                                                                                    let m230 = v30;
                                                                                                                    match m230.uncons() {
                                                                                                                        None => {
                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                        }
                                                                                                                        Some((v31, v32)) => {
                                                                                                                            let m231 = v32;
                                                                                                                            match m231.uncons() {
                                                                                                                                None => {
                                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                                }
                                                                                                                                Some((v33, v34)) => {
                                                                                                                                    let m232 = v34;
                                                                                                                                    match m232.uncons() {
                                                                                                                                        None => {
                                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                                        }
                                                                                                                                        Some((v35, v36)) => {
                                                                                                                                            let m233 = v36;
                                                                                                                                            match m233.uncons() {
                                                                                                                                                None => {
                                                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                                                }
                                                                                                                                                Some((v37, v38)) => {
                                                                                                                                                    let m234 = v38;
                                                                                                                                                    match m234.uncons() {
                                                                                                                                                        None => {
                                                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                                                        }
                                                                                                                                                        Some((v39, v40)) => {
                                                                                                                                                            let m235 = v40;
                                                                                                                                                            match m235.uncons() {
                                                                                                                                                                None => {
                                                                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                                                                }
                                                                                                                                                                Some((v41, v42)) => {
                                                                                                                                                                    let m236 = v42;
                                                                                                                                                                    match m236.uncons() {
                                                                                                                                                                        None => {
                                                                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                                                                        }
                                                                                                                                                                        Some((v43, v44)) => {
                                                                                                                                                                            let m237 = v44;
                                                                                                                                                                            match m237.uncons() {
                                                                                                                                                                                None => {
                                                                                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                                                                                }
                                                                                                                                                                                Some((v45, v46)) => {
                                                                                                                                                                                    let m238 = v46;
                                                                                                                                                                                    match m238.uncons() {
                                                                                                                                                                                        None => {
                                                                                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                                                                                        }
                                                                                                                                                                                        Some((v47, v48)) => {
                                                                                                                                                                                            let m239 = v48;
                                                                                                                                                                                            match m239.uncons() {
                                                                                                                                                                                                None => {
                                                                                                                                                                                                    Ok(List::<List<i64>>::nil())
                                                                                                                                                                                                }
                                                                                                                                                                                                Some((v49, v50)) => {
                                                                                                                                                                                                    let m240 = v50;
                                                                                                                                                                                                    match m240.uncons() {
                                                                                                                                                                                                        None => {
                                                                                                                                                                                                            Ok(List::<List<i64>>::nil())
                                                                                                                                                                                                        }
                                                                                                                                                                                                        Some((v51, _)) => {
                                                                                                                                                                                                            f86(v3, v5, v7, v9, v11, v13, v15, v17, v19, v21, v23, v25, v27, v29, v31, v33, v35, v37, v39, v41, v43, v45, v47, v49, v51, v1, v2)
                                                                                                                                                                                                        }
                                                                                                                                                                                                    }
                                                                                                                                                                                                }
                                                                                                                                                                                            }
                                                                                                                                                                                        }
                                                                                                                                                                                    }
                                                                                                                                                                                }
                                                                                                                                                                            }
                                                                                                                                                                        }
                                                                                                                                                                    }
                                                                                                                                                                }
                                                                                                                                                            }
                                                                                                                                                        }
                                                                                                                                                    }
                                                                                                                                                }
                                                                                                                                            }
                                                                                                                                        }
                                                                                                                                    }
                                                                                                                                }
                                                                                                                            }
                                                                                                                        }
                                                                                                                    }
                                                                                                                }
                                                                                                            }
                                                                                                        }
                                                                                                    }
                                                                                                }
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn f73(v0: List<List<i64>>) -> R<List<List<i64>>> {
    f23(Fn2::F87, List::<List<i64>>::nil(), v0)
}

pub fn f74() -> List<List<i64>> {
    List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::cons(f77(), List::<List<i64>>::nil()))))))))))))))
}

pub fn f75(v0: List<List<i64>>, v1: List<i64>) -> R<List<List<i64>>> {
    let a241 = List::cons(v1.clone(), List::cons(v1.clone(), f8(f23(Fn2::F88, List::<List<i64>>::nil(), v0)?)?));
    let a242 = List::cons(v1.clone(), List::cons(v1, List::<List<i64>>::nil()));
    Ok(append_list(a241, a242))
}

pub fn f76(v0: List<i64>) -> List<i64> {
    let a243 = List::cons(0i64, List::cons(0i64, v0));
    let a244 = List::cons(0i64, List::cons(0i64, List::<i64>::nil()));
    append_list(a243, a244)
}

pub fn f77() -> List<i64> {
    List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::<i64>::nil()))))))))))))))
}

pub fn f78(v0: List<List<i64>>) -> R<List<List<i64>>> {
    f8({
        let (_, h245) = f83(Fn10::F89, ((List::<i64>::nil(), 0i64), List::<List<i64>>::nil()), v0)?;
        h245
    })
}

pub fn f79() -> List<i64> {
    List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::cons(0i64, List::<i64>::nil()))))))))))))))))))))))))))))
}

pub fn f80() -> List<List<i64>> {
    List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::cons(f79(), List::<List<i64>>::nil()))))))))))))))))))))))))))))
}

pub fn f81(v0: Fn9, p249: List<i64>, p250: List<List<i64>>) -> List<i64> {
    let m248 = (p249, p250);
    {
        let mut m248 = m248;
        loop {
            let step = {
                let (v1, v2) = m248;
                let m246 = v2;
                match m246.uncons() {
                    None => {
                        Err::<(List<i64>, List<List<i64>>), List<i64>>(v1)
                    }
                    Some((v3, v4)) => {
                        Ok::<(List<i64>, List<List<i64>>), List<i64>>(({
                            let c247: Fn9 = v0.clone();
                            c247.apply(v1, v3)
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m248 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f82(v0: List<i64>, v1: List<i64>) -> List<i64> {
    let a251 = v0;
    let a252 = v1;
    append_list(a251, a252)
}

pub fn f83(v0: Fn10, p256: ((List<i64>, i64), List<List<i64>>), p257: List<List<i64>>) -> R<((List<i64>, i64), List<List<i64>>)> {
    let m255 = (p256, p257);
    {
        let mut m255 = m255;
        loop {
            let step = {
                let (v1, v2) = m255;
                let m253 = v2;
                match m253.uncons() {
                    None => {
                        Err::<(((List<i64>, i64), List<List<i64>>), List<List<i64>>), R<((List<i64>, i64), List<List<i64>>)>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(((List<i64>, i64), List<List<i64>>), List<List<i64>>), R<((List<i64>, i64), List<List<i64>>)>>(({
                            let c254: Fn10 = v0.clone();
                            c254.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m255 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f84(v0: ((List<i64>, i64), List<List<i64>>), v1: List<i64>) -> R<((List<i64>, i64), List<List<i64>>)> {
    let v2: List<i64> = {
        let (h258, _) = {
            let (h259, _) = v0.clone();
            h259
        };
        h258
    };
    let v3: i64 = {
        let (_, h260) = {
            let (h261, _) = v0;
            h261
        };
        h260
    };
    let v4: List<i64> = f90(v2, v1)?;
    let v5: bool = {
        let m264 = {
            let a262 = 1i64;
            let a263 = v3;
            compare(a262, a263)
        };
        match m264 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        }
    };
    let v6: List<List<i64>> = if v5 {
        List::cons(f91(v4.clone())?, {
            let (_, h265) = v0;
            h265
        })
    } else {
        let (_, h266) = v0;
        h266
    };
    let v7: List<i64> = if v5 {
        f77()
    } else {
        v4
    };
    let v8: i64 = if v5 {
        0i64
    } else {
        let a268 = v3;
        let a269 = {
            let a267 = 1i64;
            int_neg(a267)?
        };
        int_sub(a268, a269)?
    };
    Ok(((v7, v8), v6))
}

pub fn f85(v0: i64, v1: i64, v2: i64, v3: List<List<i64>>, v4: List<i64>) -> R<List<List<i64>>> {
    Ok(List::cons(f92(v1, v2, v0, v4)?, v3))
}

pub fn f86(v0: i64, v1: i64, v2: i64, v3: i64, v4: i64, v5: i64, v6: i64, v7: i64, v8: i64, v9: i64, v10: i64, v11: i64, v12: i64, v13: i64, v14: i64, v15: i64, v16: i64, v17: i64, v18: i64, v19: i64, v20: i64, v21: i64, v22: i64, v23: i64, v24: i64, v25: List<List<i64>>, v26: List<List<i64>>) -> R<List<List<i64>>> {
    let (_, h270) = {
        let (_, h271) = {
            let (_, h272) = f93(Fn11::F94(v0, v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v20, v21, v22, v23, v24), ((List::<i64>::nil(), (List::<i64>::nil(), List::<i64>::nil())), ((List::<i64>::nil(), v26), (0i64, List::<List<i64>>::nil()))), v25)?;
            h272
        };
        h271
    };
    Ok(h270)
}

pub fn f87(v0: List<List<i64>>, v1: List<i64>) -> R<List<List<i64>>> {
    Ok(List::cons(f34(v1)?, v0))
}

pub fn f88(v0: List<List<i64>>, v1: List<i64>) -> List<List<i64>> {
    List::cons(f76(v1), v0)
}

pub fn f89(v0: ((List<i64>, i64), List<List<i64>>), v1: List<i64>) -> R<((List<i64>, i64), List<List<i64>>)> {
    let v2: List<i64> = {
        let (h273, _) = {
            let (h274, _) = v0.clone();
            h274
        };
        h273
    };
    let v3: i64 = {
        let (_, h275) = {
            let (h276, _) = v0;
            h276
        };
        h275
    };
    let v4: List<i64> = f95(f90(v2, v1.clone())?)?;
    let v5: List<List<i64>> = {
        let m279 = {
            let a277 = 0i64;
            let a278 = v3;
            compare(a277, a278)
        };
        if match m279 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            List::cons(v4, {
                let (_, h280) = v0;
                h280
            })
        } else {
            let (_, h281) = v0;
            h281
        }
    };
    Ok(((v1, {
        let a282 = 1i64;
        let a283 = v3;
        int_sub(a282, a283)?
    }), v5))
}

pub fn f90(v0: List<i64>, v1: List<i64>) -> R<List<i64>> {
    f34({
        let (_, h284) = f96(Fn12::F97, (v1, List::<i64>::nil()), v0);
        h284
    })
}

pub fn f91(v0: List<i64>) -> R<List<i64>> {
    f34({
        let (_, h285) = f98(Fn13::F99, ((0i64, 0i64), List::<i64>::nil()), v0)?;
        h285
    })
}

pub fn f92(v0: i64, v1: i64, v2: i64, v3: List<i64>) -> R<List<i64>> {
    f62(Fn7::F100(v2, v0, v1), List::<i64>::nil(), v3)
}

pub fn f93(v0: Fn11, p289: ((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>))), p290: List<List<i64>>) -> R<((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)))> {
    let m288 = (p289, p290);
    {
        let mut m288 = m288;
        loop {
            let step = {
                let (v1, v2) = m288;
                let m286 = v2;
                match m286.uncons() {
                    None => {
                        Err::<(((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>))), List<List<i64>>), R<((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)))>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>))), List<List<i64>>), R<((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)))>>(({
                            let c287: Fn11 = v0.clone();
                            c287.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m288 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f94(v0: i64, v1: i64, v2: i64, v3: i64, v4: i64, v5: i64, v6: i64, v7: i64, v8: i64, v9: i64, v10: i64, v11: i64, v12: i64, v13: i64, v14: i64, v15: i64, v16: i64, v17: i64, v18: i64, v19: i64, v20: i64, v21: i64, v22: i64, v23: i64, v24: i64, v25: ((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>))), v26: List<i64>) -> R<((List<i64>, (List<i64>, List<i64>)), ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)))> {
    let v27: (List<i64>, (List<i64>, List<i64>)) = {
        let (h291, _) = v25;
        h291
    };
    let v28: (List<i64>, List<i64>) = {
        let (_, h292) = v27;
        h292
    };
    let v29: ((List<i64>, List<List<i64>>), (i64, List<List<i64>>)) = {
        let (_, h293) = v25;
        h293
    };
    let v30: (List<i64>, List<List<i64>>) = {
        let (h294, _) = v29;
        h294
    };
    let v31: (i64, List<List<i64>>) = {
        let (_, h295) = v29;
        h295
    };
    let v34: (List<i64>, List<List<i64>>) = {
        let m297 = {
            let (_, h296) = v30.clone();
            h296
        };
        match m297.uncons() {
            None => {
                (List::<i64>::nil(), List::<List<i64>>::nil())
            }
            Some((v32, v33)) => {
                (v32, v33)
            }
        }
    };
    let v35: List<i64> = {
        let (h298, _) = v34;
        h298
    };
    let v36: List<List<i64>> = {
        let (_, h299) = v34;
        h299
    };
    let v37: bool = {
        let m303 = {
            let a301 = 3i64;
            let a302 = {
                let (h300, _) = v31.clone();
                h300
            };
            compare(a301, a302)
        };
        match m303 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        }
    };
    let v38: List<i64> = f101(v0, v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v20, v21, v22, v23, v24, v35, {
        let (h304, _) = v27;
        h304
    }, {
        let (h305, _) = v28.clone();
        h305
    }, {
        let (_, h306) = v28.clone();
        h306
    }, {
        let (h307, _) = v30.clone();
        h307
    }, v26.clone())?;
    let v39: List<List<i64>> = if v37 {
        List::cons(v38, {
            let (_, h308) = v31;
            h308
        })
    } else {
        let (_, h309) = v31;
        h309
    };
    let v40: List<List<i64>> = if v37 {
        v36
    } else {
        let (_, h310) = v30;
        h310
    };
    Ok((({
        let (h311, _) = v28;
        h311
    }, ({
        let (_, h312) = v28;
        h312
    }, {
        let (h313, _) = v30;
        h313
    })), ((v26, v40), ({
        let a316 = {
            let (h314, _) = v31;
            h314
        };
        let a317 = {
            let a315 = 1i64;
            int_neg(a315)?
        };
        int_sub(a316, a317)?
    }, v39))))
}

pub fn f95(v0: List<i64>) -> R<List<i64>> {
    f34({
        let (_, h318) = f98(Fn13::F102, ((0i64, 0i64), List::<i64>::nil()), v0)?;
        h318
    })
}

pub fn f96(v0: Fn12, p322: (List<i64>, List<i64>), p323: List<i64>) -> (List<i64>, List<i64>) {
    let m321 = (p322, p323);
    {
        let mut m321 = m321;
        loop {
            let step = {
                let (v1, v2) = m321;
                let m319 = v2;
                match m319.uncons() {
                    None => {
                        Err::<((List<i64>, List<i64>), List<i64>), (List<i64>, List<i64>)>(v1)
                    }
                    Some((v3, v4)) => {
                        Ok::<((List<i64>, List<i64>), List<i64>), (List<i64>, List<i64>)>(({
                            let c320: Fn12 = v0.clone();
                            c320.apply(v1, v3)
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m321 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f97(v0: (List<i64>, List<i64>), v1: i64) -> (List<i64>, List<i64>) {
    let m325 = {
        let (h324, _) = v0;
        h324
    };
    match m325.uncons() {
        None => {
            (List::<i64>::nil(), List::cons(v1, {
                let (_, h326) = v0;
                h326
            }))
        }
        Some((v2, v3)) => {
            (v3, List::cons({
                let m329 = {
                    let a327 = v1;
                    let a328 = v2;
                    compare(a327, a328)
                };
                if match m329 {
                    Ordering::Less => {
                        true
                    }
                    Ordering::Equal => {
                        false
                    }
                    Ordering::Greater => {
                        false
                    }
                } {
                    v2
                } else {
                    v1
                }
            }, {
                let (_, h330) = v0;
                h330
            }))
        }
    }
}

pub fn f98(v0: Fn13, p334: ((i64, i64), List<i64>), p335: List<i64>) -> R<((i64, i64), List<i64>)> {
    let m333 = (p334, p335);
    {
        let mut m333 = m333;
        loop {
            let step = {
                let (v1, v2) = m333;
                let m331 = v2;
                match m331.uncons() {
                    None => {
                        Err::<(((i64, i64), List<i64>), List<i64>), R<((i64, i64), List<i64>)>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(((i64, i64), List<i64>), List<i64>), R<((i64, i64), List<i64>)>>(({
                            let c332: Fn13 = v0.clone();
                            c332.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m333 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f99(v0: ((i64, i64), List<i64>), v1: i64) -> R<((i64, i64), List<i64>)> {
    let v2: i64 = {
        let (h336, _) = {
            let (h337, _) = v0.clone();
            h337
        };
        h336
    };
    let v3: i64 = {
        let (_, h338) = {
            let (h339, _) = v0;
            h339
        };
        h338
    };
    let v4: i64 = {
        let m342 = {
            let a340 = v2;
            let a341 = v1;
            compare(a340, a341)
        };
        if match m342 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            v1
        } else {
            v2
        }
    };
    let v5: bool = {
        let m345 = {
            let a343 = 1i64;
            let a344 = v3;
            compare(a343, a344)
        };
        match m345 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        }
    };
    let v6: List<i64> = if v5 {
        List::cons(v4, {
            let (_, h346) = v0;
            h346
        })
    } else {
        let (_, h347) = v0;
        h347
    };
    let v7: i64 = if v5 {
        0i64
    } else {
        v4
    };
    let v8: i64 = if v5 {
        0i64
    } else {
        let a349 = v3;
        let a350 = {
            let a348 = 1i64;
            int_neg(a348)?
        };
        int_sub(a349, a350)?
    };
    Ok(((v7, v8), v6))
}

pub fn f100(v0: i64, v1: i64, v2: i64, v3: List<i64>, v4: i64) -> R<List<i64>> {
    Ok(List::cons(f35(v1, v2, v0, v4)?, v3))
}

pub fn f101(v0: i64, v1: i64, v2: i64, v3: i64, v4: i64, v5: i64, v6: i64, v7: i64, v8: i64, v9: i64, v10: i64, v11: i64, v12: i64, v13: i64, v14: i64, v15: i64, v16: i64, v17: i64, v18: i64, v19: i64, v20: i64, v21: i64, v22: i64, v23: i64, v24: i64, v25: List<i64>, v26: List<i64>, v27: List<i64>, v28: List<i64>, v29: List<i64>, v30: List<i64>) -> R<List<i64>> {
    let (_, h351) = {
        let (_, h352) = {
            let (_, h353) = {
                let (_, h354) = {
                    let (_, h355) = f103(Fn14::F104(v0, v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v20, v21, v22, v23, v24), ((((v27, (v28, v29)), (v30, (v25, 0i64))), ((0i64, (0i64, 0i64)), ((0i64, 0i64), (0i64, 0i64)))), (((0i64, (0i64, 0i64)), ((0i64, 0i64), (0i64, 0i64))), ((0i64, (0i64, 0i64)), ((0i64, 0i64), (0i64, List::<i64>::nil()))))), v26)?;
                    h355
                };
                h354
            };
            h353
        };
        h352
    };
    Ok(h351)
}

pub fn f102(v0: ((i64, i64), List<i64>), v1: i64) -> R<((i64, i64), List<i64>)> {
    let v2: i64 = {
        let (h356, _) = {
            let (h357, _) = v0.clone();
            h357
        };
        h356
    };
    let v3: i64 = {
        let (_, h358) = {
            let (h359, _) = v0;
            h359
        };
        h358
    };
    let v4: i64 = {
        let m362 = {
            let a360 = v2;
            let a361 = v1;
            compare(a360, a361)
        };
        if match m362 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            v1
        } else {
            v2
        }
    };
    let v5: List<i64> = {
        let m365 = {
            let a363 = 0i64;
            let a364 = v3;
            compare(a363, a364)
        };
        if match m365 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        } {
            List::cons(v4, {
                let (_, h366) = v0;
                h366
            })
        } else {
            let (_, h367) = v0;
            h367
        }
    };
    Ok(((v1, {
        let a368 = 1i64;
        let a369 = v3;
        int_sub(a368, a369)?
    }), v5))
}

pub fn f103(v0: Fn14, p373: ((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))))), p374: List<i64>) -> R<((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))))> {
    let m372 = (p373, p374);
    {
        let mut m372 = m372;
        loop {
            let step = {
                let (v1, v2) = m372;
                let m370 = v2;
                match m370.uncons() {
                    None => {
                        Err::<(((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))))), List<i64>), R<((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))))>>(Ok(v1))
                    }
                    Some((v3, v4)) => {
                        Ok::<(((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))))), List<i64>), R<((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))))>>(({
                            let c371: Fn14 = v0.clone();
                            c371.apply(v1, v3)?
                        }, v4))
                    }
                }
            };
            match step {
                Ok(next) => { m372 = next; }
                Err(done) => break done,
            }
        }
    }
}

pub fn f104(v0: i64, v1: i64, v2: i64, v3: i64, v4: i64, v5: i64, v6: i64, v7: i64, v8: i64, v9: i64, v10: i64, v11: i64, v12: i64, v13: i64, v14: i64, v15: i64, v16: i64, v17: i64, v18: i64, v19: i64, v20: i64, v21: i64, v22: i64, v23: i64, v24: i64, v25: ((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))))), v26: i64) -> R<((((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))), (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))))> {
    let v27: (((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, i64)))) = {
        let (h375, _) = v25;
        h375
    };
    let v28: ((List<i64>, (List<i64>, List<i64>)), (List<i64>, (List<i64>, i64))) = {
        let (h376, _) = v27;
        h376
    };
    let v29: (List<i64>, (List<i64>, List<i64>)) = {
        let (h377, _) = v28;
        h377
    };
    let v30: (List<i64>, List<i64>) = {
        let (_, h378) = v29;
        h378
    };
    let v31: (List<i64>, (List<i64>, i64)) = {
        let (_, h379) = v28;
        h379
    };
    let v32: (List<i64>, i64) = {
        let (_, h380) = v31;
        h380
    };
    let v33: ((i64, (i64, i64)), ((i64, i64), (i64, i64))) = {
        let (_, h381) = v27;
        h381
    };
    let v34: (i64, (i64, i64)) = {
        let (h382, _) = v33;
        h382
    };
    let v35: (i64, i64) = {
        let (_, h383) = v34;
        h383
    };
    let v36: ((i64, i64), (i64, i64)) = {
        let (_, h384) = v33;
        h384
    };
    let v37: (i64, i64) = {
        let (h385, _) = v36;
        h385
    };
    let v38: (i64, i64) = {
        let (_, h386) = v36;
        h386
    };
    let v39: (((i64, (i64, i64)), ((i64, i64), (i64, i64))), ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>)))) = {
        let (_, h387) = v25;
        h387
    };
    let v40: ((i64, (i64, i64)), ((i64, i64), (i64, i64))) = {
        let (h388, _) = v39;
        h388
    };
    let v41: (i64, (i64, i64)) = {
        let (h389, _) = v40;
        h389
    };
    let v42: (i64, i64) = {
        let (_, h390) = v41;
        h390
    };
    let v43: ((i64, i64), (i64, i64)) = {
        let (_, h391) = v40;
        h391
    };
    let v44: (i64, i64) = {
        let (h392, _) = v43;
        h392
    };
    let v45: (i64, i64) = {
        let (_, h393) = v43;
        h393
    };
    let v46: ((i64, (i64, i64)), ((i64, i64), (i64, List<i64>))) = {
        let (_, h394) = v39;
        h394
    };
    let v47: (i64, (i64, i64)) = {
        let (h395, _) = v46;
        h395
    };
    let v48: (i64, i64) = {
        let (_, h396) = v47;
        h396
    };
    let v49: ((i64, i64), (i64, List<i64>)) = {
        let (_, h397) = v46;
        h397
    };
    let v50: (i64, i64) = {
        let (h398, _) = v49;
        h398
    };
    let v51: (i64, List<i64>) = {
        let (_, h399) = v49;
        h399
    };
    let v54: (i64, List<i64>) = {
        let m401 = {
            let (h400, _) = v29;
            h400
        };
        match m401.uncons() {
            None => {
                (0i64, List::<i64>::nil())
            }
            Some((v52, v53)) => {
                (v52, v53)
            }
        }
    };
    let v55: i64 = {
        let (h402, _) = v54;
        h402
    };
    let v56: List<i64> = {
        let (_, h403) = v54;
        h403
    };
    let v59: (i64, List<i64>) = {
        let m405 = {
            let (h404, _) = v30;
            h404
        };
        match m405.uncons() {
            None => {
                (0i64, List::<i64>::nil())
            }
            Some((v57, v58)) => {
                (v57, v58)
            }
        }
    };
    let v60: i64 = {
        let (h406, _) = v59;
        h406
    };
    let v61: List<i64> = {
        let (_, h407) = v59;
        h407
    };
    let v64: (i64, List<i64>) = {
        let m409 = {
            let (_, h408) = v30;
            h408
        };
        match m409.uncons() {
            None => {
                (0i64, List::<i64>::nil())
            }
            Some((v62, v63)) => {
                (v62, v63)
            }
        }
    };
    let v65: i64 = {
        let (h410, _) = v64;
        h410
    };
    let v66: List<i64> = {
        let (_, h411) = v64;
        h411
    };
    let v69: (i64, List<i64>) = {
        let m413 = {
            let (h412, _) = v31;
            h412
        };
        match m413.uncons() {
            None => {
                (0i64, List::<i64>::nil())
            }
            Some((v67, v68)) => {
                (v67, v68)
            }
        }
    };
    let v70: i64 = {
        let (h414, _) = v69;
        h414
    };
    let v71: List<i64> = {
        let (_, h415) = v69;
        h415
    };
    let v74: (i64, List<i64>) = {
        let m417 = {
            let (h416, _) = v32.clone();
            h416
        };
        match m417.uncons() {
            None => {
                (0i64, List::<i64>::nil())
            }
            Some((v72, v73)) => {
                (v72, v73)
            }
        }
    };
    let v75: i64 = {
        let (h418, _) = v74;
        h418
    };
    let v76: List<i64> = {
        let (_, h419) = v74;
        h419
    };
    let v77: bool = {
        let m423 = {
            let a421 = 3i64;
            let a422 = {
                let (h420, _) = v51.clone();
                h420
            };
            compare(a421, a422)
        };
        match m423 {
            Ordering::Less => {
                true
            }
            Ordering::Equal => {
                false
            }
            Ordering::Greater => {
                false
            }
        }
    };
    let v78: i64 = {
        let a567 = v75;
        let a568 = {
            let a566 = {
                let a564 = {
                    let a489 = {
                        let a454 = {
                            let a437 = {
                                let a425 = v0;
                                let a426 = {
                                    let (_, h424) = v32;
                                    h424
                                };
                                int_mul(a425, a426)?
                            };
                            let a438 = {
                                let a436 = {
                                    let a434 = {
                                        let a428 = v1;
                                        let a429 = {
                                            let (h427, _) = v34;
                                            h427
                                        };
                                        int_mul(a428, a429)?
                                    };
                                    let a435 = {
                                        let a433 = {
                                            let a431 = v2;
                                            let a432 = {
                                                let (h430, _) = v35;
                                                h430
                                            };
                                            int_mul(a431, a432)?
                                        };
                                        int_neg(a433)?
                                    };
                                    int_sub(a434, a435)?
                                };
                                int_neg(a436)?
                            };
                            int_sub(a437, a438)?
                        };
                        let a455 = {
                            let a453 = {
                                let a451 = {
                                    let a440 = v3;
                                    let a441 = {
                                        let (_, h439) = v35;
                                        h439
                                    };
                                    int_mul(a440, a441)?
                                };
                                let a452 = {
                                    let a450 = {
                                        let a448 = {
                                            let a442 = v4;
                                            let a443 = v26;
                                            int_mul(a442, a443)?
                                        };
                                        let a449 = {
                                            let a447 = {
                                                let a445 = v5;
                                                let a446 = {
                                                    let (h444, _) = v37;
                                                    h444
                                                };
                                                int_mul(a445, a446)?
                                            };
                                            int_neg(a447)?
                                        };
                                        int_sub(a448, a449)?
                                    };
                                    int_neg(a450)?
                                };
                                int_sub(a451, a452)?
                            };
                            int_neg(a453)?
                        };
                        int_sub(a454, a455)?
                    };
                    let a490 = {
                        let a488 = {
                            let a486 = {
                                let a469 = {
                                    let a457 = v6;
                                    let a458 = {
                                        let (_, h456) = v37;
                                        h456
                                    };
                                    int_mul(a457, a458)?
                                };
                                let a470 = {
                                    let a468 = {
                                        let a466 = {
                                            let a460 = v7;
                                            let a461 = {
                                                let (h459, _) = v38;
                                                h459
                                            };
                                            int_mul(a460, a461)?
                                        };
                                        let a467 = {
                                            let a465 = {
                                                let a463 = v8;
                                                let a464 = {
                                                    let (_, h462) = v38;
                                                    h462
                                                };
                                                int_mul(a463, a464)?
                                            };
                                            int_neg(a465)?
                                        };
                                        int_sub(a466, a467)?
                                    };
                                    int_neg(a468)?
                                };
                                int_sub(a469, a470)?
                            };
                            let a487 = {
                                let a485 = {
                                    let a483 = {
                                        let a471 = v9;
                                        let a472 = v55;
                                        int_mul(a471, a472)?
                                    };
                                    let a484 = {
                                        let a482 = {
                                            let a480 = {
                                                let a474 = v10;
                                                let a475 = {
                                                    let (h473, _) = v41;
                                                    h473
                                                };
                                                int_mul(a474, a475)?
                                            };
                                            let a481 = {
                                                let a479 = {
                                                    let a477 = v11;
                                                    let a478 = {
                                                        let (h476, _) = v42;
                                                        h476
                                                    };
                                                    int_mul(a477, a478)?
                                                };
                                                int_neg(a479)?
                                            };
                                            int_sub(a480, a481)?
                                        };
                                        int_neg(a482)?
                                    };
                                    int_sub(a483, a484)?
                                };
                                int_neg(a485)?
                            };
                            int_sub(a486, a487)?
                        };
                        int_neg(a488)?
                    };
                    int_sub(a489, a490)?
                };
                let a565 = {
                    let a563 = {
                        let a561 = {
                            let a521 = {
                                let a503 = {
                                    let a492 = v12;
                                    let a493 = {
                                        let (_, h491) = v42;
                                        h491
                                    };
                                    int_mul(a492, a493)?
                                };
                                let a504 = {
                                    let a502 = {
                                        let a500 = {
                                            let a495 = v13;
                                            let a496 = {
                                                let (h494, _) = v44;
                                                h494
                                            };
                                            int_mul(a495, a496)?
                                        };
                                        let a501 = {
                                            let a499 = {
                                                let a497 = v14;
                                                let a498 = v60;
                                                int_mul(a497, a498)?
                                            };
                                            int_neg(a499)?
                                        };
                                        int_sub(a500, a501)?
                                    };
                                    int_neg(a502)?
                                };
                                int_sub(a503, a504)?
                            };
                            let a522 = {
                                let a520 = {
                                    let a518 = {
                                        let a506 = v15;
                                        let a507 = {
                                            let (_, h505) = v44;
                                            h505
                                        };
                                        int_mul(a506, a507)?
                                    };
                                    let a519 = {
                                        let a517 = {
                                            let a515 = {
                                                let a509 = v16;
                                                let a510 = {
                                                    let (h508, _) = v45;
                                                    h508
                                                };
                                                int_mul(a509, a510)?
                                            };
                                            let a516 = {
                                                let a514 = {
                                                    let a512 = v17;
                                                    let a513 = {
                                                        let (_, h511) = v45;
                                                        h511
                                                    };
                                                    int_mul(a512, a513)?
                                                };
                                                int_neg(a514)?
                                            };
                                            int_sub(a515, a516)?
                                        };
                                        int_neg(a517)?
                                    };
                                    int_sub(a518, a519)?
                                };
                                int_neg(a520)?
                            };
                            int_sub(a521, a522)?
                        };
                        let a562 = {
                            let a560 = {
                                let a558 = {
                                    let a535 = {
                                        let a524 = v18;
                                        let a525 = {
                                            let (h523, _) = v47;
                                            h523
                                        };
                                        int_mul(a524, a525)?
                                    };
                                    let a536 = {
                                        let a534 = {
                                            let a532 = {
                                                let a526 = v19;
                                                let a527 = v65;
                                                int_mul(a526, a527)?
                                            };
                                            let a533 = {
                                                let a531 = {
                                                    let a529 = v20;
                                                    let a530 = {
                                                        let (h528, _) = v48;
                                                        h528
                                                    };
                                                    int_mul(a529, a530)?
                                                };
                                                int_neg(a531)?
                                            };
                                            int_sub(a532, a533)?
                                        };
                                        int_neg(a534)?
                                    };
                                    int_sub(a535, a536)?
                                };
                                let a559 = {
                                    let a557 = {
                                        let a555 = {
                                            let a544 = {
                                                let a538 = v21;
                                                let a539 = {
                                                    let (_, h537) = v48;
                                                    h537
                                                };
                                                int_mul(a538, a539)?
                                            };
                                            let a545 = {
                                                let a543 = {
                                                    let a541 = v22;
                                                    let a542 = {
                                                        let (h540, _) = v50;
                                                        h540
                                                    };
                                                    int_mul(a541, a542)?
                                                };
                                                int_neg(a543)?
                                            };
                                            int_sub(a544, a545)?
                                        };
                                        let a556 = {
                                            let a554 = {
                                                let a552 = {
                                                    let a547 = v23;
                                                    let a548 = {
                                                        let (_, h546) = v50;
                                                        h546
                                                    };
                                                    int_mul(a547, a548)?
                                                };
                                                let a553 = {
                                                    let a551 = {
                                                        let a549 = v24;
                                                        let a550 = v70;
                                                        int_mul(a549, a550)?
                                                    };
                                                    int_neg(a551)?
                                                };
                                                int_sub(a552, a553)?
                                            };
                                            int_neg(a554)?
                                        };
                                        int_sub(a555, a556)?
                                    };
                                    int_neg(a557)?
                                };
                                int_sub(a558, a559)?
                            };
                            int_neg(a560)?
                        };
                        int_sub(a561, a562)?
                    };
                    int_neg(a563)?
                };
                int_sub(a564, a565)?
            };
            int_neg(a566)?
        };
        int_sub(a567, a568)?
    };
    let v79: List<i64> = if v77 {
        List::cons(v78, {
            let (_, h569) = v51;
            h569
        })
    } else {
        let (_, h570) = v51;
        h570
    };
    let v80: List<i64> = if v77 {
        v76
    } else {
        let (h571, _) = v32;
        h571
    };
    Ok(((((v56, (v61, v66)), (v71, (v80, {
        let (h572, _) = v34;
        h572
    }))), (({
        let (h573, _) = v35;
        h573
    }, ({
        let (_, h574) = v35;
        h574
    }, v26)), (({
        let (_, h575) = v37;
        h575
    }, {
        let (h576, _) = v38;
        h576
    }), ({
        let (_, h577) = v38;
        h577
    }, v55)))), ((({
        let (h578, _) = v42;
        h578
    }, ({
        let (_, h579) = v42;
        h579
    }, {
        let (h580, _) = v44;
        h580
    })), ((v60, {
        let (h581, _) = v45;
        h581
    }), ({
        let (_, h582) = v45;
        h582
    }, {
        let (h583, _) = v47;
        h583
    }))), ((v65, ({
        let (_, h584) = v48;
        h584
    }, {
        let (h585, _) = v50;
        h585
    })), (({
        let (_, h586) = v50;
        h586
    }, v70), ({
        let a589 = {
            let (h587, _) = v51;
            h587
        };
        let a590 = {
            let a588 = 1i64;
            int_neg(a588)?
        };
        int_sub(a589, a590)?
    }, v79))))))
}

pub fn run(p0: Bytes) -> R<Result<u64, (bool, bool)>> {
    f0(p0)
}

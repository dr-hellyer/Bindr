;; Compares one fingerprint with every stored one, 16 numbers at a time.
;; scan(vectors, count, query, out): vectors are 512 x int8 a row, the query
;; 512 x int16, and out gets one int32 dot product a row.
;; After a change: npx wat2wasm scan.wat, and put the bytes in src/vision/scan.ts as base64.
(module
  (memory (export "memory") 1)
  (func (export "scan") (param $v i32) (param $n i32) (param $q i32) (param $out i32)
    (local $i i32) (local $a v128) (local $b v128) (local $x v128)
    (if (i32.eqz (local.get $n)) (then (return)))
    (loop $row
      (local.set $i (i32.const 0))
      (local.set $a (v128.const i32x4 0 0 0 0))
      (local.set $b (v128.const i32x4 0 0 0 0))
      (loop $part
        (local.set $x (v128.load (i32.add (local.get $v) (local.get $i))))
        (local.set $a (i32x4.add (local.get $a) (i32x4.dot_i16x8_s
          (i16x8.extend_low_i8x16_s (local.get $x))
          (v128.load (i32.add (local.get $q) (i32.shl (local.get $i) (i32.const 1)))))))
        (local.set $b (i32x4.add (local.get $b) (i32x4.dot_i16x8_s
          (i16x8.extend_high_i8x16_s (local.get $x))
          (v128.load offset=16 (i32.add (local.get $q) (i32.shl (local.get $i) (i32.const 1)))))))
        (br_if $part (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 16))) (i32.const 512))))
      (local.set $a (i32x4.add (local.get $a) (local.get $b)))
      (i32.store (local.get $out) (i32.add
        (i32.add (i32x4.extract_lane 0 (local.get $a)) (i32x4.extract_lane 1 (local.get $a)))
        (i32.add (i32x4.extract_lane 2 (local.get $a)) (i32x4.extract_lane 3 (local.get $a)))))
      (local.set $out (i32.add (local.get $out) (i32.const 4)))
      (local.set $v (i32.add (local.get $v) (i32.const 512)))
      (br_if $row (local.tee $n (i32.sub (local.get $n) (i32.const 1)))))))

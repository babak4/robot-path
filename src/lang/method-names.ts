// The methods that Rust's own types have, at the version in check.ts. A name that is not here
// is one that rustc has no method for, so it gives E0599. To remake the lists, call every
// name in the metadata of core, alloc and std on a value of each type, and keep those that
// rustc does not answer with "no method named".
const words = (text: string) => new Set(text.split(" "));

// A number whose kind is not settled, as in let a = 1, gets E0689 for a name that some trait
// of Rust's has, and E0599 for one that none has. Each of these was asked of rustc.
export const ON_UNSETTLED_NUMBER = {
  ambiguous: words(
    "add all any as_ref as_str bytes concat contains copy deref div drop extend find floor " +
      "fmt hash is_empty join len lines mul next parse round size split sqrt sub",
  ),
  missing: words(
    "append append_all clear decode drain encode ends_with endswith first format fule " +
      "insert is_none is_some isdigit items keys launch length lower peek pop push push_back " +
      "push_str refuel remove repeat replace retain reverse sort sort_by sorted starts_with " +
      "startswith strip swap title to_lowercase to_uppercase trim unwrap update upper values " +
      "walk",
  ),
};

// Rust gives these to every type, or looks for them on every type, and has words of its own
// for them.
const EVERY = words(
  "align_to array_chunks async_call_once borrow borrow_error borrow_mut borrow_vec " +
    "borrowing_sub call_once call_once_force chain clamp clamp_to clone clone_from " +
    "clone_from_cell clone_from_ref clone_from_ref_in clone_from_slice clone_into " +
    "clone_to_uninit clone_try_fold cloned closest cmp cmp_by collect collect_into copied " +
    "coroutine count cursor_front_mut cycle enumerate eq eq_by filter filter_map flat_map " +
    "flatten fold for_each fuse ge get_cloned gt ino inputs inspect intersperse " +
    "intersperse_with into into_arc into_err into_future into_iter into_key into_mut into_ok " +
    "into_owned into_pin into_raw into_rc into_ref into_vec io is_borrowed is_owned " +
    "is_partitioned is_sorted is_sorted_by is_sorted_by_key last le lt map map_while " +
    "map_windows max max_by max_by_key min min_by min_by_key move_size_limit nan_to ne no one " +
    "owned partial_cmp partial_cmp_by partition partition_in_place peekable product reduce rev " +
    "rfold scan set_scope_id skip skip_while step_by sum take take_while to to_owned to_string " +
    "try_borrow try_borrow_mut try_clone try_clone_from_ref try_exists try_insert try_into " +
    "try_shrink_to type_ascribe type_info type_name unzip with_borrow with_borrow_mut zip",
);
// These it finds on a & to anything, and on a &mut to anything.
const LENT = words("as_ref async_call async_call_mut call call_mut");
const LENT_TO_CHANGE = words(
  "advance_back_by advance_by all any as_mut by_ref find find_map is_empty len next next_back " +
    "next_chunk next_chunk_back nth nth_back position rfind rposition size_hint try_collect " +
    "try_find try_fold try_for_each try_reduce try_rfold",
);
const OF_VEC = words(
  "align_to_mut align_to_offsets allocator append append_elements append_elements_unreserved " +
    "array_windows as_array as_chunks as_chunks_mut as_chunks_unchecked as_chunks_unchecked_mut " +
    "as_mut as_mut_array as_mut_ptr as_mut_ptr_range as_mut_slice as_non_null as_ptr " +
    "as_ptr_range as_rchunks as_rchunks_mut as_ref as_simd as_simd_mut as_slice " +
    "as_uninit_slice_mut binary_search binary_search_by binary_search_by_key capacity chunk_by " +
    "chunk_by_mut chunks chunks_exact chunks_exact_mut chunks_mut clear concat connect contains " +
    "copy_from_slice copy_within dedup dedup_by dedup_by_key drain drop element_offset " +
    "ends_with extend extend_desugared extend_from_slice extend_from_within extend_one " +
    "extend_one_unchecked extend_reserve extend_trusted extend_with extract_if fill fill_with " +
    "first first_chunk first_chunk_mut first_mut get get_disjoint_mut " +
    "get_disjoint_unchecked_mut get_mut get_unchecked get_unchecked_mut index index_mut insert " +
    "insert_mut into_array into_boxed_slice into_chunks into_parts into_parts_with_allocator " +
    "into_raw_parts into_raw_parts_with_allocator is_empty iter iter_mut join last_chunk " +
    "last_chunk_mut last_mut leak len partial_sort_unstable partial_sort_unstable_by " +
    "partial_sort_unstable_by_key partition_dedup partition_dedup_by partition_dedup_by_key " +
    "partition_point peek_mut pop pop_if push push_mut push_within_capacity rchunks " +
    "rchunks_exact rchunks_exact_mut rchunks_mut recycle remove repeat reserve reserve_exact " +
    "resize resize_with retain retain_mut reverse rotate_left rotate_right rsplit rsplit_mut " +
    "rsplit_once rsplitn rsplitn_mut select_nth_unstable select_nth_unstable_by " +
    "select_nth_unstable_by_key set_len shift_left shift_right shrink_to shrink_to_fit sort " +
    "sort_by sort_by_cached_key sort_by_key sort_unstable sort_unstable_by sort_unstable_by_key " +
    "spare_capacity_mut splice split split_at split_at_checked split_at_mut " +
    "split_at_mut_checked split_at_mut_unchecked split_at_spare_mut split_at_spare_mut_with_len " +
    "split_at_unchecked split_first split_first_chunk split_first_chunk_mut split_first_mut " +
    "split_inclusive split_inclusive_mut split_last split_last_chunk split_last_chunk_mut " +
    "split_last_mut split_mut split_off split_once splitn splitn_mut starts_with " +
    "strip_circumfix strip_prefix strip_suffix subslice_range swap swap_remove swap_unchecked " +
    "swap_with_slice to_vec to_vec_in trim_prefix trim_suffix truncate try_append_elements " +
    "try_remove try_reserve try_reserve_exact try_shrink_to_fit windows",
);
// An array has most of those of a Vec too.
const OF_ARRAY = words(
  "async_call async_call_mut call call_mut each_mut each_ref rsplit_array_mut " +
    "rsplit_array_ref split_array_mut split_array_ref split_off_first split_off_last try_map",
);
const OF_OPTION = words(
  "and and_then as_deref as_deref_mut as_mut as_mut_slice as_ref as_slice expect " +
    "get_or_insert get_or_insert_default get_or_insert_with get_or_try_insert_with insert " +
    "into_flat_iter is_none is_none_or is_some is_some_and iter iter_mut len map_or " +
    "map_or_default map_or_else ok_or ok_or_else or or_else replace take_if unwrap unwrap_or " +
    "unwrap_or_default unwrap_or_else unwrap_unchecked xor zip_with",
);
const OF_STRING = words(
  "as_ascii as_ascii_unchecked as_bytes as_bytes_mut as_mut as_mut_ptr as_mut_str as_mut_vec " +
    "as_ptr as_ref as_str as_utf8_pattern bytes capacity ceil_char_boundary char_indices chars " +
    "clear contains copy_from_str drain encode_utf16 ends_with eq_ignore_ascii_case " +
    "eq_ignore_case_unnormalized escape_debug escape_default escape_unicode extend " +
    "extend_from_within extend_one extend_one_unchecked extend_reserve find floor_char_boundary " +
    "get get_mut get_unchecked get_unchecked_mut index index_mut insert insert_str " +
    "into_boxed_str into_bytes into_chars into_raw_parts is_ascii is_char_boundary " +
    "is_contained_in is_empty is_prefix_of leak len lines lines_any make_ascii_lowercase " +
    "make_ascii_uppercase match_indices matches parse pop push push_str push_str_slice remove " +
    "remove_matches repeat replace replace_first replace_last replace_range replacen reserve " +
    "reserve_exact retain rfind rmatch_indices rmatches rsplit rsplit_once rsplit_terminator " +
    "rsplitn shrink_to shrink_to_fit slice_mut_unchecked slice_unchecked split " +
    "split_ascii_whitespace split_at split_at_checked split_at_mut split_at_mut_checked " +
    "split_at_mut_unchecked split_at_unchecked split_inclusive split_off split_once " +
    "split_terminator split_whitespace splitn starts_with strip_circumfix strip_prefix " +
    "strip_prefix_of strip_suffix strip_suffix_of substr_range to_ascii_lowercase " +
    "to_ascii_uppercase to_casefold_unnormalized to_lowercase to_uppercase trim trim_ascii " +
    "trim_ascii_end trim_ascii_start trim_end trim_end_matches trim_left trim_left_matches " +
    "trim_matches trim_prefix trim_right trim_right_matches trim_start trim_start_matches " +
    "trim_suffix truncate try_push_str try_reserve try_reserve_exact word_to_titlecase " +
    "write_char write_fmt write_str",
);
const OF_NUMBERS = words(
  "abs abs_diff add_assign as_ascii as_ascii_unchecked as_raw_fd bit_width bitand_assign " +
    "bitor bitor_assign bitxor bitxor_assign carrying_add carrying_carryless_mul carrying_mul " +
    "carrying_mul_add carryless_mul cast_signed cast_unsigned checked_abs checked_add " +
    "checked_add_signed checked_add_unsigned checked_cast checked_cast_signed " +
    "checked_cast_unsigned checked_div checked_div_euclid checked_div_exact checked_ilog " +
    "checked_ilog10 checked_ilog2 checked_isqrt checked_mul checked_neg " +
    "checked_next_multiple_of checked_next_power_of_two checked_pow checked_rem " +
    "checked_rem_euclid checked_shl checked_shr checked_signed_diff checked_sub " +
    "checked_sub_signed checked_sub_unsigned checked_truncate clamp_magnitude count_ones " +
    "count_zeros deposit_bits div_assign div_ceil div_euclid div_exact div_floor " +
    "eq_ignore_ascii_case escape_ascii extract_bits format_into funnel_shl funnel_shr get " +
    "get_unchecked_mut highest_one ilog ilog10 ilog2 index index_mut " +
    "internal_saturating_truncate into_raw_fd is_ascii is_ascii_alphabetic " +
    "is_ascii_alphanumeric is_ascii_control is_ascii_digit is_ascii_graphic is_ascii_hexdigit " +
    "is_ascii_lowercase is_ascii_octdigit is_ascii_punctuation is_ascii_uppercase " +
    "is_ascii_whitespace is_multiple_of is_negative is_positive is_power_of_two " +
    "is_utf8_char_boundary isolate_highest_one isolate_lowest_one isqrt leading_ones " +
    "leading_zeros lo lowest_one make_ascii_lowercase make_ascii_uppercase midpoint mul_assign " +
    "neg next_multiple_of next_power_of_two ok_or ok_or_else overflowing_abs overflowing_add " +
    "overflowing_add_signed overflowing_add_unsigned overflowing_div overflowing_div_euclid " +
    "overflowing_mul overflowing_neg overflowing_pow overflowing_rem overflowing_rem_euclid " +
    "overflowing_shl overflowing_shr overflowing_sub overflowing_sub_signed " +
    "overflowing_sub_unsigned pow rem_assign rem_euclid reverse_bits rotate_left rotate_right " +
    "saturating_abs saturating_add saturating_add_signed saturating_add_unsigned " +
    "saturating_cast saturating_cast_signed saturating_cast_unsigned saturating_div " +
    "saturating_mul saturating_neg saturating_pow saturating_sub saturating_sub_signed " +
    "saturating_sub_unsigned saturating_truncate share shl shl_assign shl_exact shr shr_assign " +
    "shr_exact signum strict_abs strict_add strict_add_signed strict_add_unsigned strict_cast " +
    "strict_cast_signed strict_cast_unsigned strict_div strict_div_euclid strict_mul strict_neg " +
    "strict_pow strict_rem strict_rem_euclid strict_shl strict_shr strict_sub strict_sub_signed " +
    "strict_sub_unsigned sub_assign swap_bytes then then_some to_ascii_lowercase " +
    "to_ascii_uppercase to_be to_be_bytes to_le to_le_bytes to_ne_bytes toggle trailing_ones " +
    "trailing_zeros truncate unbounded_shl unbounded_shr unchecked_add unchecked_cast " +
    "unchecked_disjoint_bitor unchecked_div_exact unchecked_funnel_shl unchecked_funnel_shr " +
    "unchecked_mul unchecked_neg unchecked_shl unchecked_shl_exact unchecked_shr " +
    "unchecked_shr_exact unchecked_sub unsigned unsigned_abs widen widening_carryless_mul " +
    "widening_mul wrapping_abs wrapping_add wrapping_add_signed wrapping_add_unsigned " +
    "wrapping_cast wrapping_div wrapping_div_euclid wrapping_mul wrapping_neg " +
    "wrapping_next_power_of_two wrapping_pow wrapping_rem wrapping_rem_euclid wrapping_shl " +
    "wrapping_shr wrapping_sub wrapping_sub_signed wrapping_sub_unsigned",
);

export type Has = "struct" | "vec" | "option" | "String" | "number" | "other";

const NAMES: Record<Has, Set<string>[]> = {
  struct: [],
  vec: [OF_VEC],
  option: [OF_OPTION],
  String: [OF_STRING],
  number: [OF_NUMBERS],
  other: [OF_VEC, OF_ARRAY, OF_STRING],
};

// Whether Rust itself may have a method of this name for a type, or for a & or a &mut to it.
export function rustHasMethod(has: Has, name: string, lent: "&" | "&mut" | null = null): boolean {
  const names = [EVERY, ...NAMES[has]];
  if (lent) names.push(LENT);
  if (lent === "&mut") names.push(LENT_TO_CHANGE);
  return names.some((known) => known.has(name));
}

<?php

use ISC\Plugin;
use ISC\Helpers;

/**
 * Integration with the Block editor
 */
class ISC_Block_Options {
	/**
	 * Construct an instance of ISC_Block_Options
	 */
	public function __construct() {
		add_action( 'init', [ $this, 'init' ] );
	}

	/**
	 * Check, if block options are enabled
	 *
	 * @return bool
	 */
	public static function enabled(): bool {
		$options = Plugin::get_options();
		// if settings don’t exist, block options are enabled by default
		if ( ! array_key_exists( 'block_options', $options )
			|| $options['block_options']
			|| apply_filters( 'isc_force_block_options', false ) ) {
			return true;
		}
		return false;
	}

	/**
	 * Register ISC fields to be usable with the REST API
	 *
	 * @return void
	 */
	public function init() {
		if ( ! Plugin::is_module_enabled( 'image_sources' ) ) {
			return;
		}

		if ( ! function_exists( 'register_block_type' ) || ! self::enabled() ) {
			// if block options are disabled, at least add a link to the media library where one can adjust the source
			add_action( 'enqueue_block_editor_assets', [ $this, 'edit_link_assets' ] );
			return;
		}

		add_action( 'enqueue_block_editor_assets', [ $this, 'editor_assets' ] );

		register_post_meta(
			'attachment',
			'isc_image_source',
			[
				'show_in_rest' => true,
				'single'       => true,
				'type'         => 'string',
			]
		);
		register_post_meta(
			'attachment',
			'isc_image_source_url',
			[
				'show_in_rest' => true,
				'single'       => true,
				'type'         => 'string',
			]
		);
		register_post_meta(
			'attachment',
			'isc_image_licence',
			[
				'sanitize_callback' => 'sanitize_text_field',
				'show_in_rest'      => true,
				'single'            => true,
				'type'              => 'string',
			]
		);
		register_post_meta(
			'attachment',
			\ISC\Image_Sources\Ai_Labels::META_KEY,
			[
'sanitize_callback' => [ '\\ISC\\Image_Sources\\Ai_Labels', 'sanitize_label' ],
				'show_in_rest'      => true,
				'single'            => true,
				'type'              => 'string',
			]
		);
		register_post_meta(
			'attachment',
			'isc_image_source_own',
			[
				'show_in_rest' => true,
				'single'       => true,
				'type'         => 'boolean',
			]
		);
	}

	/**
	 * Enqueue JS file and print all needed JS variables
	 */
	public function editor_assets() {
		$dependencies = [ 'jquery', 'wp-block-editor', 'wp-blocks', 'wp-components', 'wp-compose', 'wp-core-data', 'wp-data', 'wp-element', 'wp-hooks', 'wp-i18n', 'wp-notices' ];
		$screen       = get_current_screen();
		Helpers::enqueue_script( 'isc_attachment_compat', 'admin/assets/js/wp.media.view.AttachmentCompat.js', [ 'media-upload' ] );

		if ( $screen && isset( $screen->base ) && $screen->base !== 'widgets' ) {
			$dependencies[] = 'wp-editor';
		}
		Helpers::register_script(
			'isc/image-block',
			'includes/block-options/isc-image-block.js',
			$dependencies,
		);

		$plugin_options = ISC\Plugin::get_options();

		global $post, $pagenow;

		if ( ( ! empty( $post ) && current_user_can( 'edit_post', $post->ID ) ) || in_array( $pagenow, [ 'widgets.php', 'customize.php', 'site-editor.php' ], true ) ) {
			// The current user can edit the current post, or on widgets page or customizer.
			$isc_data = [ 'option' => $plugin_options ];

			// Add all our data as a variable in an inline script.
			wp_add_inline_script( 'isc/image-block', 'var iscData = ' . wp_json_encode( $isc_data ) . ';', 'before' );
		}
		// separated from register_script since wp_add_inline_script needs a working handle
		wp_enqueue_script( 'isc/image-block' );
		wp_set_script_translations( 'isc/image-block', 'image-source-control-isc' );

		Helpers::enqueue_script( 'isc/media-upload', 'admin/assets/js/media-upload.js', [ 'media-upload' ] );
	}

	/**
	 * Enqueue script to add an edit button to image blocks
	 */
	public function edit_link_assets() {
		Helpers::enqueue_script( 'isc/image-block-edit-link', 'includes/block-options/isc-image-block-edit-link.js', [ 'wp-blocks', 'wp-i18n', 'wp-element', 'wp-editor' ] );

		wp_set_script_translations( 'isc/image-block-edit-link', 'image-source-control-isc' );
	}
}

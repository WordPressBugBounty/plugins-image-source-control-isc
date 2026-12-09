(function (wp, $) {
	"use strict";

	var addFilter = wp.hooks.addFilter;
	var __ = wp.i18n.__;
	var createHigherOrderComponent = wp.compose.createHigherOrderComponent;
	var useSelect = wp.data.useSelect;
	var Fragment = wp.element.Fragment;
	var el = wp.element.createElement;
	var useState = wp.element.useState;
	var useRef = wp.element.useRef;
	var useEffect = wp.element.useEffect;
	var useCallback = wp.element.useCallback;

	var enableSourceControlOnBlocks = ['core/image', 'core/cover', 'core/media-text', 'core/post-featured-image', 'generateblocks/image'];

	var aiLabelList = [ { label: '--', value: '' } ];
	var licenceList = [''];

	var addSourceControlAttribute = function (settings, name) {
		if (!enableSourceControlOnBlocks.includes(name)) {
			return settings;
		}

		// Preserve legacy credits in existing block markup for manual recovery.
		settings.attributes = Object.assign( {}, settings.attributes, {
				isc_image_source: {
					type: 'string',
				},
				isc_image_source_own: {
					type: 'boolean'
				},
				isc_image_source_url: {
					type: 'string'
				},
				isc_ai_label: {
					type: 'string'
				},
				isc_image_licence: {
					type: 'string'
				},
			});

		return settings;
	};

	addFilter('blocks.registerBlockType', 'image-source-control/attributes', addSourceControlAttribute);

	/**
	 * Keep text edits local until blur or panel dismissal. Selections are saved on change.
	 */
	function ImageMetaControl( { control, field, imageId, value, ...controlProps } ) {
		var [ draft, setDraft ] = useState();
		var [ notice, setNotice ] = useState();
		var [ pendingSaves, setPendingSaves ] = useState( 0 );
		var submittedDraft = useRef();
		var unsentDraft = useRef();
		var mounted = useRef( true );
		var isText = control === wp.components.TextControl;
		var isCheckbox = control === wp.components.CheckboxControl;
		var saving = pendingSaves > 0;
		var saved = notice?.status === 'success' && ! draft && ! saving;

		useEffect( function () {
			if ( saved ) {
				var timeout = setTimeout( () => setNotice( undefined ), 1800 );
				return () => clearTimeout( timeout );
			}
		}, [ saved, notice ] );

		var save = useCallback( async function ( change ) {
			if ( submittedDraft.current === change ) {
				return;
			}
			submittedDraft.current = change;
			if ( unsentDraft.current === change ) {
				unsentDraft.current = undefined;
			}
			var trackProgress = mounted.current;
			if ( trackProgress ) {
				setPendingSaves( ( count ) => count + 1 );
			}
			try {
				// The entity store serializes saves and refreshes the cached media record.
				var savedImage = await wp.data.dispatch( 'core' ).saveEntityRecord(
					'postType',
					'attachment',
					{ id: imageId, meta: { [ field ]: change.value } },
					{ throwOnError: true }
				);
				if ( ! savedImage ) {
					throw new Error();
				}
				if ( mounted.current ) {
					setNotice( { status: 'success' } );
					setDraft( ( current ) => current === change ? undefined : current );
				}
			} catch ( error ) {
				var message = error?.message || 'Updating failed.';
				if ( ! mounted.current ) {
					wp.data.dispatch( 'core/notices' ).createErrorNotice( message, { type: 'snackbar' } );
					return;
				}
				setNotice( { status: 'error', message: message } );
				if ( ! isText ) {
					setDraft( ( current ) => current === change ? undefined : current );
				}
			} finally {
				if ( submittedDraft.current === change ) {
					submittedDraft.current = undefined;
				}
				if ( trackProgress && mounted.current ) {
					setPendingSaves( ( count ) => count - 1 );
				}
			}
		}, [ field, imageId, isText ] );

		useEffect( function () {
			mounted.current = true;
			return function () {
				mounted.current = false;
				// Closing the inspector can remove a focused field without calling onBlur.
				if ( unsentDraft.current ) {
					save( unsentDraft.current );
				}
			};
		}, [ save ] );

		return el( 'div', { style: { position: 'relative' } }, el( control, {
			...controlProps,
			[ isCheckbox ? 'checked' : 'value' ]: draft ? draft.value : value,
			onChange: function ( newValue ) {
				var change = { value: newValue };
				setDraft( change );
				if ( isText ) {
					unsentDraft.current = change;
				} else {
					save( change );
				}
			},
			onBlur: isText ? function () {
				if ( draft ) {
					save( draft );
				}
			} : undefined,
		} ), el( 'span', {
			role: 'status',
			style: {
				position: 'absolute',
				insetInlineEnd: '-14px',
				insetBlockStart: isCheckbox ? '3px' : '26px',
				color: '#008a20',
				pointerEvents: 'none',
			},
		}, saving && el( Fragment, null,
			el( wp.components.Spinner, { style: { display: 'block', margin: 0, width: 14, height: 14 }, 'aria-hidden': true } ),
			el( wp.components.VisuallyHidden, null, __( 'Saving', 'image-source-control-isc' ) )
		), saved && el( Fragment, null,
			el( wp.components.Dashicon, { icon: 'yes', size: 14, 'aria-hidden': true } ),
			el( wp.components.VisuallyHidden, null, __( 'Saved', 'image-source-control-isc' ) )
		) ), notice?.status === 'error' && el( wp.components.Notice, {
			status: 'error',
			isDismissible: false,
		}, notice.message ) );
	}

	var iscWithSourceControl = createHigherOrderComponent(function (BlockEdit) {
			return function (props) {
				var { imageId, imageMeta, loading } = useSelect(function (select) {
					if (!enableSourceControlOnBlocks.includes(props.name)) {
						return {};
					}

					var id = props.attributes.id || props.attributes.mediaId;

					if ( ( props.name === 'core/cover' && props.attributes.useFeaturedImage === true ) || props.name === 'core/post-featured-image' ) {
						id = select( 'core/editor' )?.getEditedPostAttribute( 'featured_media' );
					}

					if ( ! id ) {
						return {};
					}

					var core = select( 'core' );
					var args = [ 'postType', 'attachment', id ];
					return {
						imageId: id,
						imageMeta: core.getEntityRecord( ...args )?.meta,
						loading: ! core.hasFinishedResolution( 'getEntityRecord', args ),
					};
				}, [ props.name, props.attributes.id, props.attributes.mediaId, props.attributes.useFeaturedImage ]);

				if ( ! imageMeta && ! loading ) {
					return el( BlockEdit, props );
				}

				var panelFields = imageMeta ? [el(ImageMetaControl, {
						control: wp.components.TextControl,
						imageId: imageId,
						label: __('Image Source', 'image-source-control-isc'),
						field: 'isc_image_source',
						value: imageMeta.isc_image_source,
						key: 'advadsTextImageSource',
						help: __('Include the image source here.', 'image-source-control-isc'),
						__next40pxDefaultSize: true,
						__nextHasNoMarginBottom: true,
					}), el(ImageMetaControl, {
						control: wp.components.CheckboxControl,
						imageId: imageId,
						label: __('Use standard source', 'image-source-control-isc'),
						field: 'isc_image_source_own',
						value: imageMeta.isc_image_source_own,
						key: 'advadsCheckboxImageOwn',
						__nextHasNoMarginBottom: true,
					}), el(ImageMetaControl, {
						control: wp.components.TextControl,
						imageId: imageId,
						label: __('Image Source URL', 'image-source-control-isc'),
						field: 'isc_image_source_url',
						value: imageMeta.isc_image_source_url,
						key: 'advadsTextSourceUrl',
						help: __('URL to link the source text to.', 'image-source-control-isc'),
						__next40pxDefaultSize: true,
						__nextHasNoMarginBottom: true,
					})] : el( wp.components.Spinner );

				if (imageMeta && iscData.option.ai_images && iscData.option.ai_images.show_label) {
					panelFields.push(el(ImageMetaControl, {
							control: wp.components.SelectControl,
							imageId: imageId,
							label: __('AI Label', 'image-source-control-isc'),
							field: 'isc_ai_label',
							value: imageMeta.isc_ai_label,
							options: aiLabelList,
							key: 'advadsSelectAiImage',
							help: __('Choose a label for AI-generated images.', 'image-source-control-isc'),
							__next40pxDefaultSize: true,
							__nextHasNoMarginBottom: true,
						}));
				}

				if (imageMeta && iscData.option['enable_licences']) {
					panelFields.push(el(ImageMetaControl, {
							control: wp.components.SelectControl,
							imageId: imageId,
							label: __('Image License', 'image-source-control-isc'),
							field: 'isc_image_licence',
							value: imageMeta.isc_image_licence,
							options: licenceList,
							key: 'advadsSelectImageLicense',
							__next40pxDefaultSize: true,
							__nextHasNoMarginBottom: true,
						}));
				}

				// Extends the block by adding the source control fields.
				return el(Fragment, null, el(BlockEdit, props), el(wp.blockEditor.InspectorControls, null, el(wp.components.PanelBody, {
							key: imageId,
							title: __('Image Source Control', 'image-source-control-isc'),
							initialOpen: true,
						}, panelFields)));

			};
		}, 'iscWithSourceControl');

	addFilter('editor.BlockEdit', 'image-source-control/editor', iscWithSourceControl);

	$(function () {
		[
			{ label: __('AI', 'image-source-control-isc'), value: 'ai' },
			{ label: __('AI-modified', 'image-source-control-isc'), value: 'ai-modified' },
			{ label: __('AI-generated', 'image-source-control-isc'), value: 'ai-generated' },
		].forEach(function (option) {
			aiLabelList.push(option);
		});
		var allLicences = iscData.option.licences.replace(/[\r]/g, '').split("\n");
		for (var i in allLicences) {
			var label = allLicences[i].split('|');
			licenceList.push({
				label: label[0],
				value: label[0],
			});
		}
	});

})(window.wp, window.jQuery)
